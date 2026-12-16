from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.session_face_metric import SessionFaceMetric


def get_face_presence_summary(db: Session, session_id: int) -> dict:
    total_samples, face_present_samples, latest_recorded_at = (
        db.query(
            func.coalesce(func.sum(SessionFaceMetric.total_samples), 0),
            func.coalesce(func.sum(SessionFaceMetric.face_present_samples), 0),
            func.max(SessionFaceMetric.recorded_at),
        )
        .filter(SessionFaceMetric.session_id == session_id)
        .one()
    )
    total_samples = int(total_samples)
    face_present_samples = int(face_present_samples)

    return {
        "total_samples": total_samples,
        "face_present_samples": face_present_samples,
        "face_presence_ratio": (
            face_present_samples / total_samples if total_samples else None
        ),
        "recorded_at": latest_recorded_at,
    }
