from sqlalchemy import Column, DateTime, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.sql import func

from app.database.database import Base


class SessionFaceMetric(Base):
    __tablename__ = "session_face_metrics"
    __table_args__ = (
        UniqueConstraint("session_id", "batch_id", name="uq_session_face_metric_batch"),
    )

    id = Column(Integer, primary_key=True, index=True)
    session_id = Column(
        Integer,
        ForeignKey("exam_sessions.id"),
        nullable=False,
        index=True,
    )
    batch_id = Column(String(36), nullable=False)
    total_samples = Column(Integer, nullable=False)
    face_present_samples = Column(Integer, nullable=False)
    recorded_at = Column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
