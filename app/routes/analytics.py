import pandas as pd
from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.security import get_current_admin_id
from app.database.database import get_db
from app.models.exam_session import ExamSession
from app.models.monitoring_event import MonitoringEvent
from app.models.session_face_metric import SessionFaceMetric
from app.services.analytics import analyze_sessions
from app.services.integrity_analysis import EVENT_PENALTIES

router = APIRouter(
    prefix="/admin",
    tags=["Admin Analytics"],
    dependencies=[Depends(get_current_admin_id)],
)


@router.get("/analytics")
def get_platform_analytics(db: Session = Depends(get_db)):
    sessions = (
        db.query(
            ExamSession.id,
            ExamSession.status,
            ExamSession.start_time,
        )
        .filter(ExamSession.start_time.isnot(None))
        .order_by(ExamSession.id)
        .all()
    )
    session_ids = [session_id for session_id, _, _ in sessions]
    if session_ids:
        event_counts = (
            db.query(
                MonitoringEvent.session_id,
                MonitoringEvent.event_type,
                func.count(MonitoringEvent.id),
            )
            .filter(MonitoringEvent.session_id.in_(session_ids))
            .group_by(MonitoringEvent.session_id, MonitoringEvent.event_type)
            .all()
        )
        face_metrics = (
            db.query(
                SessionFaceMetric.session_id,
                func.sum(SessionFaceMetric.total_samples),
                func.sum(SessionFaceMetric.face_present_samples),
            )
            .filter(SessionFaceMetric.session_id.in_(session_ids))
            .group_by(SessionFaceMetric.session_id)
            .all()
        )
    else:
        event_counts = []
        face_metrics = []

    events_by_session = {}
    for session_id, event_type, count in event_counts:
        events_by_session.setdefault(session_id, {})[event_type] = int(count)

    face_by_session = {}
    for session_id, total_samples, face_present_samples in face_metrics:
        total_samples = int(total_samples or 0)
        face_present_samples = int(face_present_samples or 0)
        face_by_session[session_id] = (
            face_present_samples / total_samples if total_samples else None
        )

    rows = []
    for session_id, status, start_time in sessions:
        counts = events_by_session.get(session_id, {})
        event_counts_for_session = {
            event_type: counts.get(event_type, 0)
            for event_type in EVENT_PENALTIES
        }
        row = {
            "session_id": session_id,
            "status": status,
            "start_time": start_time,
            "total_events": sum(event_counts_for_session.values()),
            "face_presence_ratio": face_by_session.get(session_id),
            **event_counts_for_session,
        }
        rows.append(row)

    columns = [
        "session_id",
        "status",
        "start_time",
        "total_events",
        "face_presence_ratio",
        *EVENT_PENALTIES,
    ]
    return analyze_sessions(pd.DataFrame(rows, columns=columns))
