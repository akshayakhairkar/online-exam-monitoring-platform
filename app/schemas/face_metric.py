from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field


class FaceMetricsBatchCreate(BaseModel):
    batch_id: UUID
    total_samples: int = Field(gt=0, le=10000)
    face_present_samples: int = Field(ge=0, le=10000)


class FaceMetricsResponse(BaseModel):
    session_id: int
    session_status: str
    integrity_score: int
    risk_label: str
    alert_id: int | None = None
    total_samples: int
    face_present_samples: int
    face_presence_ratio: float | None
    face_presence_penalty: float
    recorded_at: datetime | None = None
