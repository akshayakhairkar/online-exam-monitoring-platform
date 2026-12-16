from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


class AlertStatusUpdate(BaseModel):
    status: Literal["OPEN", "REVIEWED", "RESOLVED"]


class IntegrityAlertResponse(BaseModel):
    id: int
    session_id: int
    trigger_event_type: str
    integrity_score: int
    risk_label: str
    status: str
    created_at: datetime
    evidence_available: bool
    evidence_expires_at: datetime | None


class AlertEvidenceUploadResponse(BaseModel):
    alert_id: int
    evidence_id: int
    size_bytes: int = Field(gt=0)
    expires_at: datetime
