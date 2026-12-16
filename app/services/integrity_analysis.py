from collections.abc import Mapping

import numpy as np
import pandas as pd


EVENT_PENALTIES = {
    "TAB_HIDDEN": 10,
    "WINDOW_BLUR": 5,
    "FACE_MISSING": 15,
    "CAMERA_UNAVAILABLE": 0,
}
FACE_PRESENCE_MAX_PENALTY = 20
EVENT_COOLDOWN_SECONDS = 5
DISQUALIFICATION_THRESHOLD = 60
MEDIUM_RISK_THRESHOLD = 80


def score_sessions(sessions: pd.DataFrame) -> pd.DataFrame:
    required_columns = set(EVENT_PENALTIES) | {"face_presence_ratio"}
    missing_columns = required_columns - set(sessions.columns)
    if missing_columns:
        raise ValueError(f"Missing required columns: {sorted(missing_columns)}")

    scored = sessions.copy()
    event_penalty = pd.Series(0, index=scored.index, dtype="int64")
    for event_type, weight in EVENT_PENALTIES.items():
        counts = pd.to_numeric(scored[event_type], errors="raise")
        if (
            counts.isna().any()
            or not np.isfinite(counts).all()
            or (counts < 0).any()
            or (counts % 1 != 0).any()
        ):
            raise ValueError(f"{event_type} counts must be non-negative integers")
        scored[event_type] = counts
        penalty_column = f"{event_type}_penalty"
        scored[penalty_column] = counts * weight
        event_penalty += scored[penalty_column]

    ratio = pd.to_numeric(scored["face_presence_ratio"], errors="raise")
    invalid_ratio = ratio.notna() & ~ratio.between(0, 1)
    if invalid_ratio.any():
        raise ValueError("face_presence_ratio must be between 0 and 1")

    scored["event_penalty"] = event_penalty
    scored["face_presence_penalty"] = (
        (1 - ratio.fillna(1)) * FACE_PRESENCE_MAX_PENALTY
    ).round(2)
    scored["integrity_score"] = (
        100 - scored["event_penalty"] - scored["face_presence_penalty"]
    ).clip(lower=0, upper=100).round().astype(int)
    scored["risk_label"] = "Low"
    scored.loc[scored["integrity_score"] <= MEDIUM_RISK_THRESHOLD, "risk_label"] = (
        "Medium"
    )
    scored.loc[
        scored["integrity_score"] <= DISQUALIFICATION_THRESHOLD,
        "risk_label",
    ] = "High"
    return scored


def calculate_session_integrity(
    event_counts: Mapping[str, int],
    face_presence_ratio: float | None,
) -> dict:
    session = {
        event_type: event_counts.get(event_type, 0)
        for event_type in EVENT_PENALTIES
    }
    session["face_presence_ratio"] = face_presence_ratio
    result = score_sessions(pd.DataFrame([session])).iloc[0]
    return {
        "integrity_score": int(result["integrity_score"]),
        "risk_label": str(result["risk_label"]),
        "score_penalties": {
            event_type: int(result[f"{event_type}_penalty"])
            for event_type in EVENT_PENALTIES
        },
        "face_presence_penalty": float(result["face_presence_penalty"]),
    }


def calculate_integrity_score(
    event_counts: Mapping[str, int],
) -> tuple[int, dict[str, int]]:
    result = calculate_session_integrity(event_counts, None)
    return result["integrity_score"], result["score_penalties"]
