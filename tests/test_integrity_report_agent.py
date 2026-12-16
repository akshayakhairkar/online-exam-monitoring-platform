import json
import os
import unittest
from io import BytesIO
from unittest.mock import patch
from urllib.error import URLError

from pydantic import ValidationError

from app.schemas.ai_report import IntegrityAIReport, SyntheticIntegrityProfile
from app.services.integrity_report_agent import (
    OllamaResponseError,
    OllamaUnavailable,
    format_synthetic_report_prompt,
    generate_synthetic_integrity_report,
    get_ollama_model,
)
from app.services.synthetic_report_profiles import (
    build_synthetic_integrity_profile,
)


FAKE_REPORT = {
    "summary": "The synthetic profile has a low rule-based risk score.",
    "observations": ["No focus-loss events were generated."],
    "limitations": ["Face presence is based on sampled checks."],
    "recommended_review": "A human reviewer should confirm the context.",
}


class FakeResponse:
    def __init__(self, value):
        self.content = json.dumps(value).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self):
        return self.content


class IntegrityReportAgentTests(unittest.TestCase):
    def test_synthetic_profiles_are_sent_to_ollama_and_parsed(self):
        for scenario in ("Low", "Medium", "High"):
            with self.subTest(scenario=scenario):
                profile = build_synthetic_integrity_profile(scenario)
                prompt = format_synthetic_report_prompt(profile)
                fake_response = FakeResponse(
                    {"message": {"content": json.dumps(FAKE_REPORT)}}
                )

                with patch(
                    "app.services.integrity_report_agent.urlopen",
                    return_value=fake_response,
                ) as ollama_request:
                    report = generate_synthetic_integrity_report(
                        profile,
                        "test-local-model",
                    )

                request = ollama_request.call_args.args[0]
                request_body = json.loads(request.data)
                self.assertEqual(request.full_url, "http://127.0.0.1:11434/api/chat")
                self.assertEqual(request_body["model"], "test-local-model")
                self.assertEqual(request_body["stream"], False)
                self.assertIn(scenario, prompt)
                self.assertIn("synthetic", prompt.lower())
                self.assertIsInstance(report, IntegrityAIReport)
                self.assertEqual(report.summary, FAKE_REPORT["summary"])
                self.assertNotIn("candidate_email", prompt)
                self.assertNotIn("session_id", prompt)

    def test_automatic_selection_ignores_cloud_models(self):
        tags_response = FakeResponse(
            {
                "models": [
                    {
                        "name": "kimi-k2.6:cloud",
                        "remote_host": "https://ollama.com",
                    },
                    {"name": "llama3.2:3b"},
                ]
            }
        )
        with patch.dict(os.environ, {"OLLAMA_MODEL": ""}), patch(
            "app.services.integrity_report_agent.urlopen",
            return_value=tags_response,
        ):
            model = get_ollama_model()

        self.assertEqual(model, "llama3.2:3b")

    def test_cloud_only_installation_requires_a_local_model(self):
        tags_response = FakeResponse(
            {
                "models": [
                    {
                        "name": "kimi-k2.6:cloud",
                        "remote_host": "https://ollama.com",
                    }
                ]
            }
        )
        with patch.dict(os.environ, {"OLLAMA_MODEL": ""}), patch(
            "app.services.integrity_report_agent.urlopen",
            return_value=tags_response,
        ):
            with self.assertRaisesRegex(
                OllamaUnavailable,
                "Cloud-only models found: kimi-k2.6:cloud",
            ):
                get_ollama_model()

    def test_ollama_connection_errors_are_explicit(self):
        with patch.dict(os.environ, {"OLLAMA_MODEL": ""}), patch(
            "app.services.integrity_report_agent.urlopen",
            side_effect=URLError("connection refused"),
        ):
            with self.assertRaisesRegex(OllamaUnavailable, "Could not connect"):
                get_ollama_model()

    def test_invalid_ollama_report_is_rejected(self):
        profile = build_synthetic_integrity_profile("Low")
        fake_response = FakeResponse(
            {"message": {"content": json.dumps({"summary": "Incomplete report"})}}
        )
        with patch(
            "app.services.integrity_report_agent.urlopen",
            return_value=fake_response,
        ):
            with self.assertRaisesRegex(
                OllamaResponseError,
                "did not match the required schema",
            ):
                generate_synthetic_integrity_report(profile, "test-local-model")

    def test_real_candidate_fields_are_not_allowed_in_synthetic_profile(self):
        profile = build_synthetic_integrity_profile("Low").model_dump()
        profile["candidate_email"] = "candidate@example.com"

        with self.assertRaises(ValidationError):
            SyntheticIntegrityProfile.model_validate(profile)


if __name__ == "__main__":
    unittest.main()
