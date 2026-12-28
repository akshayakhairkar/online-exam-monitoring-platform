import json
import os
import unittest
from io import BytesIO
from unittest.mock import patch
from urllib.error import URLError

from langchain_core.messages import AIMessage
from langchain_core.runnables import RunnableLambda
from pydantic import ValidationError

from app.schemas.ai_report import (
    IntegrityAIReport,
    SessionIntegrityProfile,
    SyntheticIntegrityProfile,
)
from app.services.integrity_report_agent import (
    OllamaResponseError,
    OllamaUnavailable,
    format_session_integrity_prompt,
    format_synthetic_report_prompt,
    generate_synthetic_integrity_report,
    generate_session_integrity_report,
    get_local_ollama_model,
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
SESSION_PROFILE = SessionIntegrityProfile(
    session_status="SUBMITTED",
    risk_label="Medium",
    integrity_score=70,
    total_events=3,
    event_counts={
        "TAB_HIDDEN": 2,
        "WINDOW_BLUR": 1,
        "FACE_MISSING": 0,
        "CAMERA_UNAVAILABLE": 0,
    },
    score_penalties={
        "TAB_HIDDEN": 20,
        "WINDOW_BLUR": 5,
        "FACE_MISSING": 0,
        "CAMERA_UNAVAILABLE": 0,
    },
    face_presence_ratio=0.75,
    face_sample_count=20,
    face_present_samples=15,
    face_presence_penalty=5,
)


class FakeResponse:
    def __init__(self, value):
        self.content = json.dumps(value).encode("utf-8")

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False

    def read(self):
        return self.content


class FakeChain:
    def __init__(self, result):
        self.result = result
        self.input = None

    def invoke(self, values):
        self.input = values
        return self.result


class IntegrityReportAgentTests(unittest.TestCase):
    def test_synthetic_profiles_are_sent_to_ollama_and_parsed(self):
        for scenario in ("Low", "Medium", "High"):
            with self.subTest(scenario=scenario):
                profile = build_synthetic_integrity_profile(scenario)
                prompt = format_synthetic_report_prompt(profile)
                fake_chain = FakeChain(IntegrityAIReport.model_validate(FAKE_REPORT))

                with patch(
                    "app.services.integrity_report_agent._build_integrity_report_chain",
                    return_value=fake_chain,
                ) as build_chain:
                    report = generate_synthetic_integrity_report(
                        profile,
                        "test-local-model",
                    )

                self.assertEqual(build_chain.call_args.args[0], "test-local-model")
                self.assertFalse(build_chain.call_args.kwargs["require_local"])
                self.assertIn(scenario, prompt)
                self.assertIn("synthetic", prompt.lower())
                self.assertIsInstance(report, IntegrityAIReport)
                self.assertEqual(report.summary, FAKE_REPORT["summary"])
                self.assertNotIn("candidate_email", prompt)
                self.assertNotIn("session_id", prompt)
                self.assertIn(prompt, fake_chain.input["prompt"])
                self.assertIn("JSON schema", fake_chain.input["format_instructions"])

    def test_langchain_prompt_and_ollama_runnable_validate_the_report(self):
        profile = build_synthetic_integrity_profile("Low")

        def fake_ollama(prompt_value):
            self.assertIn("synthetic", prompt_value.to_string().lower())
            return AIMessage(content=json.dumps(FAKE_REPORT))

        with patch(
            "app.services.integrity_report_agent.ChatOllama",
            return_value=RunnableLambda(fake_ollama),
        ) as ollama:
            report = generate_synthetic_integrity_report(profile, "test-model")

        self.assertEqual(report.summary, FAKE_REPORT["summary"])
        self.assertEqual(ollama.call_args.kwargs["model"], "test-model")
        self.assertEqual(ollama.call_args.kwargs["temperature"], 0)
        self.assertEqual(ollama.call_args.kwargs["format"], "json")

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

    def test_session_reports_select_an_installed_local_model_only(self):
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
        with patch.dict(
            os.environ,
            {"OLLAMA_BASE_URL": "http://127.0.0.1:11434", "OLLAMA_MODEL": ""},
        ), patch(
            "app.services.integrity_report_agent.urlopen",
            return_value=tags_response,
        ):
            model = get_local_ollama_model()

        self.assertEqual(model, "llama3.2:3b")

    def test_session_report_rejects_non_local_ollama_endpoint(self):
        with patch.dict(
            os.environ,
            {
                "OLLAMA_BASE_URL": "https://ollama.example.com",
                "OLLAMA_MODEL": "llama3.2:3b",
            },
        ), patch(
            "app.services.integrity_report_agent.urlopen",
        ) as ollama_request:
            with self.assertRaisesRegex(OllamaUnavailable, "local Ollama endpoint"):
                get_local_ollama_model()

        ollama_request.assert_not_called()

    def test_session_reports_reject_configured_cloud_model(self):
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
        with patch.dict(
            os.environ,
            {
                "OLLAMA_BASE_URL": "http://127.0.0.1:11434",
                "OLLAMA_MODEL": "kimi-k2.6:cloud",
            },
        ), patch(
            "app.services.integrity_report_agent.urlopen",
            return_value=tags_response,
        ):
            with self.assertRaisesRegex(OllamaUnavailable, "cannot use an Ollama Cloud"):
                get_local_ollama_model()

    def test_session_report_prompt_uses_only_minimized_monitoring_summary(self):
        prompt = format_session_integrity_prompt(SESSION_PROFILE)

        self.assertIn('"TAB_HIDDEN":2', prompt)
        self.assertIn('"integrity_score":70', prompt)
        self.assertIn("Do not infer intent", prompt)
        self.assertNotIn('"session_id"', prompt)
        self.assertNotIn('"candidate_id"', prompt)

    def test_session_profile_allows_unavailable_face_sampling(self):
        profile_data = SESSION_PROFILE.model_dump()
        profile_data.update(
            {
                "face_presence_ratio": None,
                "face_sample_count": 0,
                "face_present_samples": 0,
            }
        )
        profile = SessionIntegrityProfile.model_validate(profile_data)

        prompt = format_session_integrity_prompt(profile)

        self.assertIn('"face_presence_ratio":null', prompt)
        self.assertIn('"face_sample_count":0', prompt)

    def test_session_report_is_generated_through_local_ollama(self):
        fake_chain = FakeChain(IntegrityAIReport.model_validate(FAKE_REPORT))
        with patch.dict(
            os.environ,
            {"OLLAMA_BASE_URL": "http://127.0.0.1:11434"},
        ), patch(
            "app.services.integrity_report_agent._build_integrity_report_chain",
            return_value=fake_chain,
        ) as build_chain:
            report = generate_session_integrity_report(
                SESSION_PROFILE,
                "test-local-model",
            )

        self.assertEqual(build_chain.call_args.args[0], "test-local-model")
        self.assertTrue(build_chain.call_args.kwargs["require_local"])
        self.assertEqual(report.summary, FAKE_REPORT["summary"])
        self.assertNotIn('"session_id"', fake_chain.input["prompt"])

    def test_session_report_generation_rechecks_local_endpoint(self):
        with patch.dict(
            os.environ,
            {"OLLAMA_BASE_URL": "https://ollama.example.com"},
        ), patch(
            "app.services.integrity_report_agent.urlopen",
        ) as ollama_request:
            with self.assertRaisesRegex(OllamaUnavailable, "local Ollama endpoint"):
                generate_session_integrity_report(
                    SESSION_PROFILE,
                    "test-model",
                )

        ollama_request.assert_not_called()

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
        fake_chain = FakeChain({"summary": "Incomplete report"})
        with patch(
            "app.services.integrity_report_agent._build_integrity_report_chain",
            return_value=fake_chain,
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
