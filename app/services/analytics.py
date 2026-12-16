import base64
from io import BytesIO
from threading import Lock

import matplotlib

matplotlib.use("Agg")

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import seaborn as sns
from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler

from app.services.integrity_analysis import EVENT_PENALTIES, score_sessions

_PLOT_LOCK = Lock()
RISK_ORDER = ["Low", "Medium", "High"]
SCORE_BUCKETS = ["0-20", "21-40", "41-60", "61-80", "81-100"]


def _encode_plot(figure) -> str:
    buffer = BytesIO()
    figure.tight_layout()
    figure.savefig(buffer, format="png", dpi=100)
    plt.close(figure)
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def _distribution_chart(distribution: list[dict]) -> str:
    with _PLOT_LOCK:
        figure, axis = plt.subplots(figsize=(8, 4))
        axis.bar(
            [item["bucket"] for item in distribution],
            [item["session_count"] for item in distribution],
            color="#4f46e5",
        )
        axis.set(title="Integrity score distribution", xlabel="Score range", ylabel="Sessions")
        return _encode_plot(figure)


def _heatmap_chart(heatmap: pd.DataFrame) -> str:
    with _PLOT_LOCK:
        figure, axis = plt.subplots(figsize=(8, 4))
        sns.heatmap(
            heatmap,
            annot=True,
            fmt=".2f",
            cmap="YlOrRd",
            linewidths=0.5,
            ax=axis,
        )
        axis.set(
            title="Average event frequency by risk level",
            xlabel="Risk level",
            ylabel="Event type",
        )
        return _encode_plot(figure)


def analyze_sessions(sessions: pd.DataFrame) -> dict:
    required = {"session_id", "face_presence_ratio", *EVENT_PENALTIES}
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

    heatmap = (
        scored.groupby("risk_label", observed=False)[list(EVENT_PENALTIES)]
        .mean()
        .reindex(RISK_ORDER)
        .transpose()
        .fillna(0)
    )
    heatmap_data = {
        "event_types": list(heatmap.index),
        "risk_levels": list(heatmap.columns),
        "average_counts": [
            [round(float(value), 2) for value in row]
            for row in heatmap.to_numpy().tolist()
        ],
    }

    risk_cohorts = []
    for risk_label in RISK_ORDER:
        cohort = scored[scored["risk_label"] == risk_label]
        if cohort.empty:
            continue
        average_face_ratio = cohort["face_presence_ratio"].mean()
        risk_cohorts.append(
            {
                "risk_label": risk_label,
                "session_count": int(len(cohort)),
                "average_integrity_score": round(
                    float(cohort["integrity_score"].mean()), 2
                ),
                "average_face_presence_ratio": (
                    round(float(average_face_ratio), 4)
                    if pd.notna(average_face_ratio)
                    else None
                ),
                "average_event_counts": {
                    event_type: round(float(cohort[event_type].mean()), 2)
                    for event_type in EVENT_PENALTIES
                },
            }
        )

    cluster_assignments = []
    cluster_profiles = []
    if not scored.empty:
        feature_columns = list(EVENT_PENALTIES) + [
            "face_presence_ratio",
            "integrity_score",
        ]
        features = scored[feature_columns].copy()
        ratio = features["face_presence_ratio"]
        ratio_median = ratio.median()
        features["face_presence_ratio"] = ratio.fillna(
            float(ratio_median) if pd.notna(ratio_median) else 0.5
        )
        feature_values = StandardScaler().fit_transform(features)
        distinct_profiles = np.unique(feature_values, axis=0).shape[0]
        cluster_count = min(3, distinct_profiles)
        labels = KMeans(
            n_clusters=cluster_count,
            random_state=42,
            n_init=10,
        ).fit_predict(feature_values)
        scored["cluster_id"] = labels
        cluster_assignments = [
            {
                "session_id": int(row.session_id),
                "cluster_id": int(row.cluster_id),
            }
            for row in scored.itertuples()
        ]
        for cluster_id, cluster in scored.groupby("cluster_id", sort=True):
            cluster_profiles.append(
                {
                    "cluster_id": int(cluster_id),
                    "session_count": int(len(cluster)),
                    "average_integrity_score": round(
                        float(cluster["integrity_score"].mean()), 2
                    ),
                    "risk_counts": {
                        risk_label: int(
                            (cluster["risk_label"] == risk_label).sum()
                        )
                        for risk_label in RISK_ORDER
                    },
                }
            )

    score_chart = _distribution_chart(score_distribution)
    heatmap_chart = _heatmap_chart(heatmap)

    return {
        "session_count": int(len(scored)),
        "integrity_score_distribution": score_distribution,
        "event_frequency_heatmap": heatmap_data,
        "risk_cohorts": risk_cohorts,
        "clusters": {
            "assignments": cluster_assignments,
            "profiles": cluster_profiles,
        },
        "charts": {
            "integrity_score_distribution": score_chart,
            "event_frequency_heatmap": heatmap_chart,
        },
    }
