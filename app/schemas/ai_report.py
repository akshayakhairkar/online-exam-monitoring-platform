from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


RiskLabel = Literal["Low", "Medium", "High"]
EventType = Literal[
    "TAB_HIDDEN",
    "WINDOW_BLUR",
    "FACE_MISSING",
    "CAMERA_UNAVAILABLE",
]
EventCounts = dict[EventType, int]


class SyntheticIntegrityProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    profile_type: Literal["synthetic_demo"] = "synthetic_demo"
    scenario: RiskLabel
    risk_label: RiskLabel
    integrity_score: int = Field(ge=0, le=100)
    face_presence_ratio: float = Field(ge=0, le=1)
    event_counts: EventCounts


class IntegrityAIReport(BaseModel):
    summary: str
    observations: list[str]
    limitations: list[str]
    recommended_review: str


class SyntheticAIReportResponse(BaseModel):
    profile: SyntheticIntegrityProfile
    report: IntegrityAIReport
    generation_mode: Literal["ollama"]
    generation_model: str


class SessionIntegrityProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")

    session_status: str
    risk_label: RiskLabel
    integrity_score: int = Field(ge=0, le=100)
    total_events: int = Field(ge=0)
    event_counts: EventCounts
    score_penalties: EventCounts
    face_presence_ratio: float | None = Field(ge=0, le=1)
    face_sample_count: int = Field(ge=0)
    face_present_samples: int = Field(ge=0)
    face_presence_penalty: float = Field(ge=0, le=20)


class SessionAIReportResponse(BaseModel):
    session_id: int
    profile: SessionIntegrityProfile
    report: IntegrityAIReport
    generation_mode: Literal["ollama_local"]
    generation_model: str
