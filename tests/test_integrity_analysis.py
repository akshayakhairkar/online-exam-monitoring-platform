import unittest

import pandas as pd

from app.services.integrity_analysis import (
    calculate_integrity_score,
    calculate_session_integrity,
    score_sessions,
)


class IntegrityAnalysisTests(unittest.TestCase):
    def test_score_uses_documented_event_penalties(self):
        score, penalties = calculate_integrity_score(
            {
                "TAB_HIDDEN": 1,
                "WINDOW_BLUR": 2,
                "FACE_MISSING": 1,
                "CAMERA_UNAVAILABLE": 1,
            }
        )

        self.assertEqual(score, 65)
        self.assertEqual(
            penalties,
            {
                "TAB_HIDDEN": 10,
                "WINDOW_BLUR": 10,
                "FACE_MISSING": 15,
                "CAMERA_UNAVAILABLE": 0,
            },
        )

    def test_score_does_not_fall_below_zero(self):
        score, _ = calculate_integrity_score({"FACE_MISSING": 10})

        self.assertEqual(score, 0)

    def test_empty_session_starts_at_one_hundred(self):
        score, penalties = calculate_integrity_score({})

        self.assertEqual(score, 100)
        self.assertEqual(set(penalties.values()), {0})

    def test_face_presence_penalty_and_normalized_risk_labels(self):
        sessions = pd.DataFrame(
            [
                {
                    "TAB_HIDDEN": 0,
                    "WINDOW_BLUR": 0,
                    "FACE_MISSING": 0,
                    "CAMERA_UNAVAILABLE": 0,
                    "face_presence_ratio": 1.0,
                },
                {
                    "TAB_HIDDEN": 2,
                    "WINDOW_BLUR": 0,
                    "FACE_MISSING": 0,
                    "CAMERA_UNAVAILABLE": 0,
                    "face_presence_ratio": 1.0,
                },
                {
                    "TAB_HIDDEN": 4,
                    "WINDOW_BLUR": 0,
                    "FACE_MISSING": 0,
                    "CAMERA_UNAVAILABLE": 0,
                    "face_presence_ratio": 1.0,
                },
                {
                    "TAB_HIDDEN": 0,
                    "WINDOW_BLUR": 0,
                    "FACE_MISSING": 0,
                    "CAMERA_UNAVAILABLE": 0,
                    "face_presence_ratio": 0.0,
                },
            ]
        )

        result = score_sessions(sessions)

        self.assertEqual(result["integrity_score"].tolist(), [100, 80, 60, 80])
        self.assertEqual(
            result["risk_label"].tolist(),
            ["Low", "Medium", "High", "Medium"],
        )

    def test_missing_face_samples_do_not_apply_face_penalty(self):
        result = calculate_session_integrity(
            {
                "TAB_HIDDEN": 1,
                "WINDOW_BLUR": 0,
                "FACE_MISSING": 0,
                "CAMERA_UNAVAILABLE": 0,
            },
            None,
        )

        self.assertEqual(result["integrity_score"], 90)
        self.assertEqual(result["face_presence_penalty"], 0)
        self.assertEqual(result["risk_label"], "Low")

    def test_invalid_face_presence_ratio_is_rejected(self):
        sessions = pd.DataFrame(
            [
                {
                    "TAB_HIDDEN": 0,
                    "WINDOW_BLUR": 0,
                    "FACE_MISSING": 0,
                    "CAMERA_UNAVAILABLE": 0,
                    "face_presence_ratio": 1.1,
                }
            ]
        )

        with self.assertRaises(ValueError):
            score_sessions(sessions)

    def test_invalid_event_counts_are_rejected(self):
        sessions = pd.DataFrame(
            [
                {
                    "TAB_HIDDEN": 1.5,
                    "WINDOW_BLUR": 0,
                    "FACE_MISSING": 0,
                    "CAMERA_UNAVAILABLE": 0,
                    "face_presence_ratio": 1.0,
                }
            ]
        )

        with self.assertRaises(ValueError):
            score_sessions(sessions)


if __name__ == "__main__":
    unittest.main()
