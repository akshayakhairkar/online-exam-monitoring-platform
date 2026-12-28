import random
import unittest
from datetime import datetime, timedelta, timezone

import pandas as pd

from app.services.analytics import analyze_sessions
from app.services.integrity_analysis import (
    DISQUALIFICATION_THRESHOLD,
    EVENT_PENALTIES,
    score_sessions,
)


def synthetic_sessions():
    random_source = random.Random(1729)
    rows = []
    session_id = 1
    profile_generators = {
        "Low": lambda: (
            random_source.choice([0, 1]),
            random_source.choice([0, 1]),
            round(random_source.uniform(0.9, 1.0), 2),
        ),
        "Medium": lambda: (
            random_source.choice([2, 3]),
            0,
            round(random_source.uniform(0.7, 0.9), 2),
        ),
        "High": lambda: (
            random_source.choice([4, 5]),
            0,
            round(random_source.uniform(0.3, 0.65), 2),
        ),
    }
    for profile in ("Low", "Medium", "High"):
        for index in range(30):
            tab_hidden, window_blur, face_ratio = profile_generators[profile]()
            event_counts = {
                "TAB_HIDDEN": tab_hidden,
                "WINDOW_BLUR": window_blur,
                "FACE_MISSING": 0,
                "CAMERA_UNAVAILABLE": random_source.choice([0, 1]),
            }
            rows.append(
                {
                    "session_id": session_id,
                    "status": "SUBMITTED" if index % 2 == 0 else "DISQUALIFIED",
                    "start_time": datetime.now(timezone.utc)
                    - timedelta(days=index % 14, minutes=session_id),
                    "total_events": sum(event_counts.values()),
                    "face_presence_ratio": face_ratio,
                    **event_counts,
                }
            )
            session_id += 1
    return pd.DataFrame(rows)


class AnalyticsTests(unittest.TestCase):
    def test_analytics_returns_actionable_aggregates_and_recent_sessions(self):
        sessions = synthetic_sessions()

        result = analyze_sessions(sessions)

        self.assertEqual(result["session_count"], 90)
        self.assertEqual(result["submitted_count"], 45)
        expected_review_count = int(
            (
                score_sessions(sessions)["integrity_score"]
                <= DISQUALIFICATION_THRESHOLD
            ).sum()
        )
        self.assertEqual(result["review_count"], expected_review_count)
        self.assertIsNotNone(result["average_integrity_score"])
        self.assertEqual(
            sum(
                bucket["session_count"]
                for bucket in result["integrity_score_distribution"]
            ),
            90,
        )
        self.assertEqual(
            [item["event_type"] for item in result["event_counts"]],
            list(EVENT_PENALTIES),
        )
        self.assertEqual(
            sum(item["session_count"] for item in result["session_status_distribution"]),
            90,
        )
        self.assertEqual(len(result["sessions_over_time"]), 14)
        self.assertEqual(
            sum(item["session_count"] for item in result["sessions_over_time"]),
            90,
        )
        heatmap = result["event_frequency_heatmap"]
        self.assertEqual(heatmap["event_types"], list(EVENT_PENALTIES))
        self.assertEqual(heatmap["risk_levels"], ["Low", "Medium", "High"])
        self.assertEqual(
            sum(heatmap["session_counts"].values()),
            90,
        )
        self.assertEqual(len(heatmap["average_counts"]), len(EVENT_PENALTIES))
        self.assertTrue(all(len(row) == 3 for row in heatmap["average_counts"]))
        clusters = result["clusters"]
        self.assertLessEqual(len(clusters["profiles"]), 3)
        self.assertEqual(
            sum(profile["session_count"] for profile in clusters["profiles"]),
            90,
        )
        self.assertEqual(clusters["imputed_face_presence_count"], 0)
        self.assertEqual(len(result["recent_sessions"]), 10)
        self.assertEqual(len(result["session_summaries"]), 90)
        self.assertEqual(
            {item["session_id"] for item in result["session_summaries"]},
            set(sessions["session_id"]),
        )
        self.assertTrue(
            all(
                0 <= item["cluster_id"] < len(clusters["profiles"])
                for item in result["session_summaries"]
            )
        )
        self.assertEqual(
            result["session_summaries"][0]["event_counts"]["TAB_HIDDEN"],
            int(sessions.iloc[0]["TAB_HIDDEN"]),
        )
        self.assertEqual(
            result["recent_sessions"],
            sorted(
                result["recent_sessions"],
                key=lambda session: (session["start_time"], session["session_id"]),
                reverse=True,
            ),
        )
        self.assertTrue(
            all(0 <= session["cluster_id"] < len(clusters["profiles"])
                for session in result["recent_sessions"])
        )

    def test_clustering_is_reproducible_and_reports_imputed_face_ratios(self):
        sessions = synthetic_sessions()
        sessions.loc[sessions.index[:3], "face_presence_ratio"] = None

        first = analyze_sessions(sessions)
        second = analyze_sessions(sessions)

        self.assertEqual(first["clusters"], second["clusters"])
        self.assertEqual(first["clusters"]["imputed_face_presence_count"], 3)
        self.assertEqual(
            [session["cluster_id"] for session in first["recent_sessions"]],
            [session["cluster_id"] for session in second["recent_sessions"]],
        )

    def test_empty_session_set_returns_empty_summaries(self):
        columns = [
            "session_id",
            "status",
            "start_time",
            "total_events",
            "face_presence_ratio",
            *EVENT_PENALTIES,
        ]

        result = analyze_sessions(pd.DataFrame(columns=columns))

        self.assertEqual(result["session_count"], 0)
        self.assertEqual(result["submitted_count"], 0)
        self.assertEqual(result["average_integrity_score"], None)
        self.assertEqual(result["review_count"], 0)
        self.assertEqual(result["session_status_distribution"], [])
        self.assertEqual(len(result["sessions_over_time"]), 14)
        self.assertTrue(all(item["session_count"] == 0 for item in result["sessions_over_time"]))
        self.assertEqual(
            result["event_frequency_heatmap"]["session_counts"],
            {"Low": 0, "Medium": 0, "High": 0},
        )
        self.assertEqual(result["clusters"]["profiles"], [])
        self.assertEqual(result["recent_sessions"], [])
        self.assertEqual(result["session_summaries"], [])
        self.assertEqual(
            sum(
                bucket["session_count"]
                for bucket in result["integrity_score_distribution"]
            ),
            0,
        )

    def test_duplicate_session_ids_are_rejected(self):
        sessions = synthetic_sessions().head(2)
        sessions.loc[sessions.index[1], "session_id"] = sessions.iloc[0]["session_id"]

        with self.assertRaisesRegex(ValueError, "unique"):
            analyze_sessions(sessions)


if __name__ == "__main__":
    unittest.main()
