from typing import Literal

from app.schemas.ai_report import SyntheticIntegrityProfile
from app.services.integrity_analysis import (
    EVENT_PENALTIES,
    calculate_session_integrity,
)

SyntheticRiskScenario = Literal["Low", "Medium", "High"]

SYNTHETIC_PROFILES = {
    "Low": {
        "TAB_HIDDEN": 0,
        "WINDOW_BLUR": 0,
        "FACE_MISSING": 0,
        "CAMERA_UNAVAILABLE": 0,
        "face_presence_ratio": 0.95,
    },
    "Medium": {
        "TAB_HIDDEN": 2,
        "WINDOW_BLUR": 1,
        "FACE_MISSING": 0,
        "CAMERA_UNAVAILABLE": 0,
        "face_presence_ratio": 0.75,
    },
    "High": {
        "TAB_HIDDEN": 3,
        "WINDOW_BLUR": 2,
        "FACE_MISSING": 1,
        "CAMERA_UNAVAILABLE": 0,
        "face_presence_ratio": 0.5,
    },
}


def build_synthetic_integrity_profile(
    scenario: SyntheticRiskScenario,
) -> SyntheticIntegrityProfile:
    source = SYNTHETIC_PROFILES[scenario]
    event_counts = {
        event_type: source[event_type]
        for event_type in EVENT_PENALTIES
    }
    analysis = calculate_session_integrity(
        event_counts,
        source["face_presence_ratio"],
    )
    return SyntheticIntegrityProfile(
        scenario=scenario,
        risk_label=analysis["risk_label"],
        integrity_score=analysis["integrity_score"],
        face_presence_ratio=source["face_presence_ratio"],
        event_counts=event_counts,
    )
