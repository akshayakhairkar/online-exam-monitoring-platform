import base64
import random
import unittest

import pandas as pd

from app.services.analytics import analyze_sessions
from app.services.integrity_analysis import EVENT_PENALTIES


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
        for _ in range(30):
            tab_hidden, window_blur, face_ratio = profile_generators[profile]()
            rows.append(
                {
                    "session_id": session_id,
                    "face_presence_ratio": face_ratio,
                    "TAB_HIDDEN": tab_hidden,
                    "WINDOW_BLUR": window_blur,
                    "FACE_MISSING": 0,
                    "CAMERA_UNAVAILABLE": random_source.choice([0, 1]),
                }
            )
            session_id += 1
    return pd.DataFrame(rows)


class AnalyticsTests(unittest.TestCase):
    def test_synthetic_sessions_produce_consistent_analytics(self):
        sessions = synthetic_sessions()

        result = analyze_sessions(sessions)

        self.assertEqual(result["session_count"], 90)
        self.assertEqual(
            sum(
                bucket["session_count"]
                for bucket in result["integrity_score_distribution"]
            ),
            90,
        )
        self.assertEqual(
            [cohort["risk_label"] for cohort in result["risk_cohorts"]],
            ["Low", "Medium", "High"],
        )
        self.assertEqual(
            [cohort["session_count"] for cohort in result["risk_cohorts"]],
            [30, 30, 30],
        )
        self.assertEqual(
            result["event_frequency_heatmap"]["event_types"],
            list(EVENT_PENALTIES),
        )
        self.assertEqual(len(result["clusters"]["assignments"]), 90)
        self.assertEqual(len(result["clusters"]["profiles"]), 3)
        for chart in result["charts"].values():
            self.assertTrue(base64.b64decode(chart).startswith(b"\x89PNG"))

    def test_clustering_is_reproducible(self):
        sessions = synthetic_sessions()

        first = analyze_sessions(sessions)
        second = analyze_sessions(sessions)

        self.assertEqual(
            first["clusters"]["assignments"],
            second["clusters"]["assignments"],
        )

    def test_empty_session_set_returns_empty_summaries_and_charts(self):
        columns = [
            "session_id",
            "face_presence_ratio",
            *EVENT_PENALTIES,
        ]

        result = analyze_sessions(pd.DataFrame(columns=columns))

        self.assertEqual(result["session_count"], 0)
        self.assertEqual(result["risk_cohorts"], [])
        self.assertEqual(result["clusters"]["assignments"], [])
        self.assertEqual(result["clusters"]["profiles"], [])
        self.assertEqual(
            sum(
                bucket["session_count"]
                for bucket in result["integrity_score_distribution"]
            ),
            0,
        )


if __name__ == "__main__":
    unittest.main()
