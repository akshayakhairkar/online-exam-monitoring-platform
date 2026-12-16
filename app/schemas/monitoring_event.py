from datetime import datetime
from typing import Literal

from pydantic import BaseModel


class MonitoringEventCreate(BaseModel):
    event_type: Literal[
        "TAB_HIDDEN",
        "WINDOW_BLUR",
        "FACE_MISSING",
        "CAMERA_UNAVAILABLE",
    ]


class MonitoringEventResponse(BaseModel):
    id: int
    session_id: int
    event_type: str
    occurred_at: datetime

    class Config:
        from_attributes = True


class MonitoringEventRecordedResponse(MonitoringEventResponse):
    session_status: str
    integrity_score: int
    risk_label: str
    alert_id: int | None = None


class SessionMonitoringReport(BaseModel):
    session_id: int
    session_status: str
    start_time: datetime | None
    end_time: datetime | None
    total_events: int
    event_counts: dict[str, int]
    integrity_score: int
    risk_label: str
    score_penalties: dict[str, int]
    face_presence_penalty: float
    total_samples: int = 0
    face_present_samples: int = 0
    face_presence_ratio: float | None = None
    recorded_at: datetime | None = None
    events: list[MonitoringEventResponse]