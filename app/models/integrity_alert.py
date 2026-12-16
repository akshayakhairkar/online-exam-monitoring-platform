from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.sql import func

from app.database.database import Base


class IntegrityAlert(Base):
    __tablename__ = "integrity_alerts"
    __table_args__ = (
        UniqueConstraint("session_id", name="uq_integrity_alert_session"),
    )

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(
        Integer,
        ForeignKey("exam_sessions.id"),
        nullable=False,
        index=True,
    )
    trigger_event_type = Column(String(40), nullable=False)
    integrity_score = Column(Integer, nullable=False)
    risk_label = Column(String(10), nullable=False)
    status = Column(String(20), nullable=False, default="OPEN")
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
