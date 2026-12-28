from typing import Literal, cast

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.security import get_current_admin_id
from app.database.database import get_db
from app.models.exam_session import ExamSession
from app.models.monitoring_event import MonitoringEvent
from app.schemas.ai_report import (
    EventCounts,
    EventType,
    SessionAIReportResponse,
    SessionIntegrityProfile,
    SyntheticAIReportResponse,
)
from app.services.integrity_report_agent import (
    OllamaResponseError,
    OllamaUnavailable,
    generate_synthetic_integrity_report,
    generate_session_integrity_report,
    get_local_ollama_model,
    get_ollama_model,
)
from app.services.face_presence import get_face_presence_summary
from app.services.integrity_analysis import EVENT_PENALTIES, calculate_session_integrity
from app.services.synthetic_report_profiles import build_synthetic_integrity_profile

router = APIRouter(
    prefix="/admin/ai-demo",
    tags=["AI Integrity Reports"],
    dependencies=[Depends(get_current_admin_id)],
)


@router.get(
    "/{scenario}",
    response_model=SyntheticAIReportResponse,
)
def get_synthetic_ai_report(
    scenario: Literal["Low", "Medium", "High"],
):
    profile = build_synthetic_integrity_profile(scenario)
    try:
        model = get_ollama_model()
        report = generate_synthetic_integrity_report(profile, model)
    except OllamaUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except OllamaResponseError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error

    return {
        "profile": profile,
        "report": report,
        "generation_mode": "ollama",
        "generation_model": model,
    }


@router.post(
    "/session/{session_id}",
    response_model=SessionAIReportResponse,
)
def get_session_ai_report(
    session_id: int,
    db: Session = Depends(get_db),
):
    session = (
        db.query(ExamSession)
        .filter(ExamSession.id == session_id)
        .first()
    )
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")
    if session.start_time is None:
        raise HTTPException(
            status_code=400,
            detail="AI reports are only available for started sessions.",
        )

    event_counts: EventCounts = {
        cast(EventType, event_type): 0
        for event_type in EVENT_PENALTIES
    }
    for event_type_value, count in (
        db.query(MonitoringEvent.event_type, func.count(MonitoringEvent.id))
        .filter(MonitoringEvent.session_id == session_id)
        .group_by(MonitoringEvent.event_type)
        .all()
    ):
        event_type = cast(str, event_type_value)
        if event_type in EVENT_PENALTIES:
            event_counts[cast(EventType, event_type)] = int(count)

    face_presence = get_face_presence_summary(db, session_id)
    event_counts_for_analysis: dict[str, int] = {
        str(event_type): count
        for event_type, count in event_counts.items()
    }
    analysis = calculate_session_integrity(
        event_counts_for_analysis,
        face_presence["face_presence_ratio"],
    )
    profile = SessionIntegrityProfile(
        session_status=cast(str, session.status),
        risk_label=analysis["risk_label"],
        integrity_score=analysis["integrity_score"],
        total_events=sum(event_counts.values()),
        event_counts=event_counts,
        score_penalties=analysis["score_penalties"],
        face_presence_ratio=face_presence["face_presence_ratio"],
        face_sample_count=face_presence["total_samples"],
        face_present_samples=face_presence["face_present_samples"],
        face_presence_penalty=analysis["face_presence_penalty"],
    )

    try:
        model = get_local_ollama_model()
        report = generate_session_integrity_report(profile, model)
    except OllamaUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except OllamaResponseError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error

    return {
        "session_id": session.id,
        "profile": profile,
        "report": report,
        "generation_mode": "ollama_local",
        "generation_model": model,
    }
