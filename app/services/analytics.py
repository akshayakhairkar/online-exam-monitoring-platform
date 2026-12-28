from datetime import datetime, timedelta, timezone

import pandas as pd
from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler

from app.services.integrity_analysis import (
    DISQUALIFICATION_THRESHOLD,
    EVENT_PENALTIES,
    score_sessions,
)

SCORE_BUCKETS = ["0-20", "21-40", "41-60", "61-80", "81-100"]
RISK_ORDER = ["Low", "Medium", "High"]
TREND_DAYS = 14
RECENT_SESSION_LIMIT = 10
MAX_CLUSTERS = 3


def _event_frequency_heatmap(scored: pd.DataFrame) -> dict:
    cohorts = {
        risk_label: scored[scored["risk_label"] == risk_label]
        for risk_label in RISK_ORDER
    }
    return {
        "event_types": list(EVENT_PENALTIES),
        "risk_levels": RISK_ORDER,
        "session_counts": {
            risk_label: int(len(cohort))
            for risk_label, cohort in cohorts.items()
        },
        "average_counts": [
            [
                round(float(cohort[event_type].mean()), 2)
                if not cohort.empty
                else 0.0
                for cohort in cohorts.values()
            ]
            for event_type in EVENT_PENALTIES
        ],
    }


def _cluster_sessions(scored: pd.DataFrame) -> tuple[dict, dict[int, int]]:
    feature_names = [*EVENT_PENALTIES, "face_presence_ratio"]
    empty_summary = {
        "feature_names": feature_names,
        "imputed_face_presence_count": 0,
        "profiles": [],
    }
    if scored.empty:
        return empty_summary, {}

    features = scored[feature_names].copy()
    missing_face_presence = features["face_presence_ratio"].isna()
    face_presence_median = features["face_presence_ratio"].median()
    features["face_presence_ratio"] = features["face_presence_ratio"].fillna(
        float(face_presence_median) if pd.notna(face_presence_median) else 0.5
    )
    cluster_count = min(
        MAX_CLUSTERS,
        int(features.drop_duplicates().shape[0]),
        len(features),
    )
    standardized_features = StandardScaler().fit_transform(features)
    labels = KMeans(
        n_clusters=cluster_count,
        random_state=42,
        n_init=10,
    ).fit_predict(standardized_features)

    clustered = scored.copy()
    clustered["cluster_id"] = labels
    profiles = []
    for cluster_id, cluster in clustered.groupby("cluster_id", sort=True):
        average_face_presence = cluster["face_presence_ratio"].mean()
        profiles.append(
            {
                "cluster_id": int(cluster_id),
                "session_count": int(len(cluster)),
                "average_integrity_score": round(
                    float(cluster["integrity_score"].mean()),
                    2,
                ),
                "average_face_presence_ratio": (
                    round(float(average_face_presence), 4)
                    if pd.notna(average_face_presence)
                    else None
                ),
                "average_event_counts": {
                    event_type: round(float(cluster[event_type].mean()), 2)
                    for event_type in EVENT_PENALTIES
                },
            }
        )

    session_clusters = {
        int(session_id): int(cluster_id)
        for session_id, cluster_id in zip(clustered["session_id"], labels)
    }
    return {
        **empty_summary,
        "imputed_face_presence_count": int(missing_face_presence.sum()),
        "profiles": profiles,
    }, session_clusters


def analyze_sessions(sessions: pd.DataFrame) -> dict:
    required = {
        "session_id",
        "status",
        "start_time",
        "total_events",
        "face_presence_ratio",
        *EVENT_PENALTIES,
    }
    missing = required - set(sessions.columns)
    if missing:
        raise ValueError(f"Missing required columns: {sorted(missing)}")

    scored = score_sessions(sessions)
    scored["session_id"] = pd.to_numeric(scored["session_id"], errors="raise")
    if scored["session_id"].isna().any() or scored["session_id"].duplicated().any():
        raise ValueError("session_id values must be present and unique")

    scored["score_bucket"] = pd.cut(
        scored["integrity_score"],
        bins=[-1, 20, 40, 60, 80, 100],
        labels=SCORE_BUCKETS,
        include_lowest=True,
    )
    distribution_counts = (
        scored["score_bucket"]
        .value_counts(sort=False)
        .reindex(SCORE_BUCKETS, fill_value=0)
    )
    score_distribution = [
        {"bucket": bucket, "session_count": int(distribution_counts[bucket])}
        for bucket in SCORE_BUCKETS
    ]

    status_distribution = [
        {"status": str(status), "session_count": int(count)}
        for status, count in scored["status"].value_counts().sort_index().items()
    ]

    today = datetime.now(timezone.utc).date()
    first_day = today - timedelta(days=TREND_DAYS - 1)
    start_dates = pd.to_datetime(scored["start_time"], utc=True, errors="raise").dt.date
    daily_counts = start_dates.value_counts()
    sessions_over_time = [
        {
            "date": (first_day + timedelta(days=offset)).isoformat(),
            "session_count": int(daily_counts.get(
                first_day + timedelta(days=offset),
                0,
            )),
        }
        for offset in range(TREND_DAYS)
    ]

    event_counts = [
        {
            "event_type": event_type,
            "count": int(scored[event_type].sum()),
        }
        for event_type in EVENT_PENALTIES
    ]
    event_frequency_heatmap = _event_frequency_heatmap(scored)
    clusters, session_clusters = _cluster_sessions(scored)
    average_integrity_score = (
        round(float(scored["integrity_score"].mean()), 2)
        if not scored.empty
        else None
    )
    review_count = int(
        (scored["integrity_score"] <= DISQUALIFICATION_THRESHOLD).sum()
    )

    recent = scored.copy()
    recent["start_time"] = pd.to_datetime(
        recent["start_time"],
        utc=True,
        errors="raise",
    )
    recent = recent.sort_values(
        ["start_time", "session_id"],
        ascending=[False, False],
    ).head(RECENT_SESSION_LIMIT)
    recent_sessions = [
        {
            "session_id": int(row.session_id),
            "status": str(row.status),
            "start_time": row.start_time.isoformat(),
            "integrity_score": int(row.integrity_score),
            "total_events": int(row.total_events),
            "cluster_id": session_clusters[int(row.session_id)],
        }
        for row in recent.itertuples()
    ]

    session_summaries = []
    for row in scored.itertuples():
        session_id = int(row.session_id)
        start_time = pd.to_datetime(row.start_time, utc=True, errors="raise")
        session_summaries.append(
            {
                "session_id": session_id,
                "status": str(row.status),
                "start_time": start_time.isoformat(),
                "integrity_score": int(row.integrity_score),
                "risk_label": str(row.risk_label),
                "total_events": int(row.total_events),
                "face_presence_ratio": (
                    float(row.face_presence_ratio)
                    if pd.notna(row.face_presence_ratio)
                    else None
                ),
                "event_counts": {
                    event_type: int(getattr(row, event_type))
                    for event_type in EVENT_PENALTIES
                },
                "cluster_id": session_clusters[session_id],
            }
        )

    submitted_count = int((scored["status"] == "SUBMITTED").sum())
    return {
        "session_count": int(len(scored)),
        "submitted_count": submitted_count,
        "average_integrity_score": average_integrity_score,
        "review_count": review_count,
        "session_status_distribution": status_distribution,
        "sessions_over_time": sessions_over_time,
        "integrity_score_distribution": score_distribution,
        "event_frequency_heatmap": event_frequency_heatmap,
        "clusters": clusters,
        "event_counts": event_counts,
        "recent_sessions": recent_sessions,
        "session_summaries": session_summaries,
    }
