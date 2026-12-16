from datetime import datetime, timedelta, timezone
from typing import cast

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import get_current_admin_id, get_current_candidate_id
from app.database.database import get_db
from app.models.exam_session import ExamSession
from app.services.alert_management import create_or_get_high_risk_alert
from app.models.monitoring_event import MonitoringEvent
from app.models.session_face_metric import SessionFaceMetric
from app.schemas.monitoring_event import (
    MonitoringEventCreate,
    MonitoringEventRecordedResponse,
    MonitoringEventResponse,
    SessionMonitoringReport,
)
from app.schemas.face_metric import FaceMetricsBatchCreate, FaceMetricsResponse
from app.services.face_presence import get_face_presence_summary
from app.services.integrity_analysis import (
    DISQUALIFICATION_THRESHOLD,
    EVENT_COOLDOWN_SECONDS,
    EVENT_PENALTIES,
    calculate_session_integrity,
)

router = APIRouter(prefix="/sessions", tags=["Monitoring Events"])


def _get_event_counts(db: Session, session_id: int) -> dict[str, int]:
    event_counts = {event_type: 0 for event_type in EVENT_PENALTIES}
    for event_type, count in (
        db.query(MonitoringEvent.event_type, func.count(MonitoringEvent.id))
        .filter(MonitoringEvent.session_id == session_id)
        .group_by(MonitoringEvent.event_type)
        .all()
    ):
        event_counts[cast(str, event_type)] = int(count)
    return event_counts


@router.post(
    "/{session_id}/face-metrics",
    response_model=FaceMetricsResponse,
)
def record_face_metrics(
    session_id: int,
    payload: FaceMetricsBatchCreate,
    db: Session = Depends(get_db),
    current_candidate_id: int = Depends(get_current_candidate_id),
):
    session = cast(
        ExamSession | None,
        db.query(ExamSession).filter(
            ExamSession.id == session_id,
            ExamSession.candidate_id == current_candidate_id,
        ).first(),
    )
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")

    if cast(str, session.status) not in {
        "IN_PROGRESS",
        "PAUSED",
        "SUBMITTED",
        "DISQUALIFIED",
    }:
        raise HTTPException(
            status_code=400,
            detail="Face metrics can only be recorded for a started session.",
        )

    if payload.face_present_samples > payload.total_samples:
        raise HTTPException(
            status_code=422,
            detail="Face-present samples cannot exceed total samples.",
        )

    batch_id = str(payload.batch_id)
    existing_batch = (
        db.query(SessionFaceMetric)
        .filter(
            SessionFaceMetric.session_id == session_id,
            SessionFaceMetric.batch_id == batch_id,
        )
        .first()
    )
    if existing_batch is not None:
        if (
            existing_batch.total_samples != payload.total_samples
            or existing_batch.face_present_samples != payload.face_present_samples
        ):
            raise HTTPException(
                status_code=409,
                detail="This batch ID has already been used with different metrics.",
            )
    else:
        db.add(
            SessionFaceMetric(
                session_id=session_id,
                batch_id=batch_id,
                total_samples=payload.total_samples,
                face_present_samples=payload.face_present_samples,
            )
        )
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            existing_batch = (
                db.query(SessionFaceMetric)
                .filter(
                    SessionFaceMetric.session_id == session_id,
                    SessionFaceMetric.batch_id == batch_id,
                )
                .first()
            )
            if existing_batch is None:
                raise
            if (
                existing_batch.total_samples != payload.total_samples
                or existing_batch.face_present_samples
                != payload.face_present_samples
            ):
                raise HTTPException(
                    status_code=409,
                    detail="This batch ID has already been used with different metrics.",
                )

    face_presence = get_face_presence_summary(db, session_id)
    analysis = calculate_session_integrity(
        _get_event_counts(db, session_id),
        face_presence["face_presence_ratio"],
    )
    alert = None
    if analysis["risk_label"] == "High":
        alert = create_or_get_high_risk_alert(
            db,
            session_id,
            "FACE_PRESENCE_RATIO",
            analysis["integrity_score"],
        )
        db.flush()
    if (
        analysis["integrity_score"] <= DISQUALIFICATION_THRESHOLD
        and cast(str, session.status) in {"IN_PROGRESS", "PAUSED"}
    ):
        session.status = "DISQUALIFIED"
        session.end_time = datetime.now(timezone.utc)
    if alert is not None or cast(str, session.status) == "DISQUALIFIED":
        db.commit()

    return {
        "session_id": session_id,
        "session_status": session.status,
        "alert_id": alert.id if alert else None,
        **analysis,
        **face_presence,
    }


@router.post(
    "/{session_id}/events",
    response_model=MonitoringEventRecordedResponse,
    status_code=status.HTTP_201_CREATED,
)
def record_event(
    session_id: int,
    payload: MonitoringEventCreate,
    db: Session = Depends(get_db),
    current_candidate_id: int = Depends(get_current_candidate_id),
):
    session = cast(
        ExamSession | None,
        db.query(ExamSession).filter(
            ExamSession.id == session_id,
            ExamSession.candidate_id == current_candidate_id,
        ).first(),
    )

    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")

    if cast(str, session.status) != "IN_PROGRESS":
        raise HTTPException(
            status_code=400,
            detail="Events can only be recorded for an in-progress session.",
        )

    cutoff = datetime.now(timezone.utc) - timedelta(
        seconds=EVENT_COOLDOWN_SECONDS
    )
    recent_event = (
        db.query(MonitoringEvent)
        .filter(
            MonitoringEvent.session_id == session_id,
            MonitoringEvent.event_type == payload.event_type,
            MonitoringEvent.occurred_at >= cutoff,
        )
        .order_by(MonitoringEvent.occurred_at.desc())
        .first()
    )
    if recent_event is not None:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=(
                f"This event type was recorded recently. "
                f"Wait {EVENT_COOLDOWN_SECONDS} seconds before retrying."
            ),
            headers={"Retry-After": str(EVENT_COOLDOWN_SECONDS)},
        )

    event = MonitoringEvent(
        session_id=session_id,
        event_type=payload.event_type,
    )
    db.add(event)
    db.flush()

    face_presence = get_face_presence_summary(db, session_id)
    analysis = calculate_session_integrity(
        _get_event_counts(db, session_id),
        face_presence["face_presence_ratio"],
    )
    integrity_score = analysis["integrity_score"]
    alert = None
    if integrity_score <= DISQUALIFICATION_THRESHOLD:
        session.status = "DISQUALIFIED"
        session.end_time = datetime.now(timezone.utc)
        alert = create_or_get_high_risk_alert(
            db,
            session_id,
            payload.event_type,
            integrity_score,
        )

    db.commit()
    db.refresh(event)
    return {
        "id": event.id,
        "session_id": event.session_id,
        "event_type": event.event_type,
        "occurred_at": event.occurred_at,
        "session_status": session.status,
        "integrity_score": integrity_score,
        "risk_label": analysis["risk_label"],
        "alert_id": alert.id if alert else None,
    }


@router.get(
    "/{session_id}/events",
    response_model=list[MonitoringEventResponse],
    dependencies=[Depends(get_current_admin_id)],
)
def list_session_events(
    session_id: int,
    db: Session = Depends(get_db),
):
    session = cast(
        ExamSession | None,
        db.query(ExamSession).filter(
            ExamSession.id == session_id
        ).first(),
    )
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")

    return (
        db.query(MonitoringEvent)
        .filter(MonitoringEvent.session_id == session_id)
        .order_by(
            MonitoringEvent.occurred_at.desc(),
            MonitoringEvent.id.desc(),
        )
        .limit(100)
        .all()
    )


@router.get(
    "/{session_id}/report",
    response_model=SessionMonitoringReport,
    dependencies=[Depends(get_current_admin_id)],
)
def get_session_report(
    session_id: int,
    db: Session = Depends(get_db),
):
    session = db.query(ExamSession).filter(
        ExamSession.id == session_id
    ).first()
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")

    events = (
        db.query(MonitoringEvent)
        .filter(MonitoringEvent.session_id == session_id)
        .order_by(
            MonitoringEvent.occurred_at.desc(),
            MonitoringEvent.id.desc(),
        )
        .all()
    )
    face_presence = get_face_presence_summary(db, session_id)
    event_counts = _get_event_counts(db, session_id)
    analysis = calculate_session_integrity(
        event_counts,
        face_presence["face_presence_ratio"],
    )
    return {
        "session_id": session.id,
        "session_status": session.status,
        "start_time": session.start_time,
        "end_time": session.end_time,
        "total_events": len(events),
        "event_counts": event_counts,
        **analysis,
        **face_presence,
        "events": events,
    }