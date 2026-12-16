from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from app.models.integrity_alert import IntegrityAlert


def create_or_get_high_risk_alert(
    db: Session,
    session_id: int,
    trigger_event_type: str,
    integrity_score: int,
) -> IntegrityAlert:
    db.execute(
        sqlite_insert(IntegrityAlert)
        .values(
            session_id=session_id,
            trigger_event_type=trigger_event_type,
            integrity_score=integrity_score,
            risk_label="High",
            status="OPEN",
        )
        .on_conflict_do_nothing(index_elements=["session_id"])
    )
    alert = (
        db.query(IntegrityAlert)
        .filter(IntegrityAlert.session_id == session_id)
        .one()
    )
    return alert
