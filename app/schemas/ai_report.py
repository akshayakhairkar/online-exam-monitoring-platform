from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


RiskLabel = Literal["Low", "Medium", "High"]
EventCounts = dict[
    Literal[
        "TAB_HIDDEN",
        "WINDOW_BLUR",
        "FACE_MISSING",
        "CAMERA_UNAVAILABLE",
    ],
    int,
]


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
