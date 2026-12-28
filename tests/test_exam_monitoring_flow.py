import asyncio
import hashlib
import json
import os
from pathlib import Path
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from unittest.mock import patch

import cv2
from fastapi import FastAPI
from cryptography.fernet import Fernet
import numpy as np
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.security import hash_password
from app.database.database import Base, get_db
from app.models.admin import Admin
from app.models.candidate import Candidate
from app.models.alert_evidence import AlertEvidence
from app.models.monitoring_event import MonitoringEvent
from app.schemas.ai_report import IntegrityAIReport, SessionIntegrityProfile
from app.routes.auth import router as auth_router
from app.routes.candidate import router as candidate_router
from app.routes.exam_session import router as session_router
from app.routes.monitoring_event import router as monitoring_event_router
from app.routes.analytics import router as analytics_router
from app.routes.ai_demo import router as ai_demo_router
from app.routes.alerts import (
    admin_router as alerts_admin_router,
    candidate_evidence_router,
)


class ExamMonitoringFlowTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        self.evidence_key_patch = patch.dict(
            os.environ,
            {"EVIDENCE_ENCRYPTION_KEY": Fernet.generate_key().decode("ascii")},
        )
        self.evidence_key_patch.start()
        Base.metadata.create_all(self.engine)
        self.session_factory = sessionmaker(bind=self.engine)

        with self.session_factory() as db:
            db.add_all(
                [
                    Candidate(
                        name="Candidate One",
                        email="candidate1@example.com",
                        password_hash=hash_password("candidate-one-pass"),
                    ),
                    Candidate(
                        name="Candidate Two",
                        email="candidate2@example.com",
                        password_hash=hash_password("candidate-two-pass"),
                    ),
                    Admin(
                        username="invigilator",
                        password_hash=hash_password("admin-test-pass"),
                    ),
                ]
            )
            db.commit()

        self.app = FastAPI()
        self.app.include_router(candidate_router)
        self.app.include_router(auth_router)
        self.app.include_router(session_router)
        self.app.include_router(monitoring_event_router)
        self.app.include_router(analytics_router)
        self.app.include_router(ai_demo_router)
        self.app.include_router(alerts_admin_router)
        self.app.include_router(candidate_evidence_router)

        def override_get_db():
            with self.session_factory() as db:
                yield db

        self.app.dependency_overrides[get_db] = override_get_db

    def tearDown(self):
        self.engine.dispose()
        self.evidence_key_patch.stop()

    def request(
        self,
        method,
        path,
        body=None,
        token=None,
        raw_body=None,
        content_type=None,
    ):
        request_body = (
            raw_body
            if raw_body is not None
            else b"" if body is None else json.dumps(body).encode("utf-8")
        )
        headers = [(b"host", b"testserver")]
        if content_type:
            headers.append((b"content-type", content_type.encode("ascii")))
        elif body is not None:
            headers.append((b"content-type", b"application/json"))
        if token:
            headers.append((b"authorization", f"Bearer {token}".encode("ascii")))

        messages = []
        body_sent = False

        async def receive():
            nonlocal body_sent
            if not body_sent:
                body_sent = True
                return {
                    "type": "http.request",
                    "body": request_body,
                    "more_body": False,
                }
            return {"type": "http.disconnect"}

        async def send(message):
            messages.append(message)

        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": method,
            "scheme": "http",
            "path": path,
            "raw_path": path.encode("ascii"),
            "query_string": b"",
            "root_path": "",
            "headers": headers,
            "client": ("127.0.0.1", 12345),
            "server": ("testserver", 80),
        }
        asyncio.run(self.app(scope, receive, send))

        response_start = next(
            message for message in messages
            if message["type"] == "http.response.start"
        )
        response_body = b"".join(
            message.get("body", b"")
            for message in messages
            if message["type"] == "http.response.body"
        )
        response_headers = {
            key.decode("latin-1").lower(): value.decode("latin-1")
            for key, value in response_start["headers"]
        }
        decoded_body = (
            json.loads(response_body)
            if response_body and "application/json" in response_headers.get("content-type", "")
            else response_body or None
        )
        return response_start["status"], response_headers, decoded_body

    def login_candidate(self, email, password):
        status_code, _, response = self.request(
            "POST",
            "/auth/login",
            {"email": email, "password": password},
        )
        self.assertEqual(status_code, 200)
        return response["access_token"]

    def test_registration_photo_upload_uses_candidate_browser_image(self):
        candidate_token = self.login_candidate(
            "candidate1@example.com",
            "candidate-one-pass",
        )
        other_candidate_token = self.login_candidate(
            "candidate2@example.com",
            "candidate-two-pass",
        )
        success, encoded_photo = cv2.imencode(
            ".jpg",
            np.full((240, 320, 3), 127, dtype=np.uint8),
        )
        self.assertTrue(success)
        boundary = "----ExamGuardRegistrationPhotoTest"
        multipart_body = (
            f"--{boundary}\r\n"
            'Content-Disposition: form-data; name="file"; filename="photo.jpg"\r\n'
            "Content-Type: image/jpeg\r\n\r\n"
        ).encode("ascii") + encoded_photo.tobytes() + (
            f"\r\n--{boundary}--\r\n"
        ).encode("ascii")
        request_options = {
            "raw_body": multipart_body,
            "content_type": f"multipart/form-data; boundary={boundary}",
        }

        with tempfile.TemporaryDirectory() as upload_dir, patch(
            "app.services.camera.UPLOADS_DIR",
            Path(upload_dir),
        ):
            status_code, _, _ = self.request(
                "POST",
                "/candidates/1/capture-photo",
                token=other_candidate_token,
                **request_options,
            )
            self.assertEqual(status_code, 404)

            status_code, _, response = self.request(
                "POST",
                "/candidates/1/capture-photo",
                token=candidate_token,
                **request_options,
            )

            self.assertEqual(status_code, 200)
            self.assertEqual(response["photo_path"], "candidate_1.jpg")
            saved_photo = Path(upload_dir) / response["photo_path"]
            self.assertTrue(saved_photo.is_file())
            with self.session_factory() as db:
                candidate = db.query(Candidate).filter(Candidate.id == 1).one()
                self.assertEqual(candidate.photo_path, str(saved_photo))

            invalid_body = (
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="file"; filename="photo.jpg"\r\n'
                "Content-Type: image/jpeg\r\n\r\n"
                "\xff\xd8\xffnot-an-image\r\n"
                f"--{boundary}--\r\n"
            ).encode("latin-1")
            status_code, _, error = self.request(
                "POST",
                "/candidates/1/capture-photo",
                token=candidate_token,
                raw_body=invalid_body,
                content_type=f"multipart/form-data; boundary={boundary}",
            )
            self.assertEqual(status_code, 422)
            self.assertIn("valid image", error["detail"])

    def test_candidate_session_event_and_admin_review_flow(self):
        status_code, _, _ = self.request("POST", "/sessions/start")
        self.assertEqual(status_code, 401)

        candidate_one_token = self.login_candidate(
            "candidate1@example.com",
            "candidate-one-pass",
        )
        candidate_two_token = self.login_candidate(
            "candidate2@example.com",
            "candidate-two-pass",
        )
        status_code, _, admin_login = self.request(
            "POST",
            "/auth/admin-login",
            {"username": "invigilator", "password": "admin-test-pass"},
        )
        self.assertEqual(status_code, 200)
        admin_token = admin_login["access_token"]

        status_code, _, _ = self.request(
            "POST",
            "/sessions/start",
            token=admin_token,
        )
        self.assertEqual(status_code, 403)

        status_code, _, session = self.request(
            "POST",
            "/sessions/start",
            token=candidate_one_token,
        )
        self.assertEqual(status_code, 200)
        session_id = session["id"]

        status_code, _, _ = self.request(
            "GET",
            f"/sessions/{session_id}",
            token=candidate_two_token,
        )
        self.assertEqual(status_code, 404)

        event_path = f"/sessions/{session_id}/events"
        status_code, _, _ = self.request(
            "POST",
            event_path,
            {"event_type": "FACE_MISSING"},
        )
        self.assertEqual(status_code, 401)

        status_code, _, _ = self.request(
            "POST",
            event_path,
            {"event_type": "TAB_HIDDEN"},
            token=candidate_two_token,
        )
        self.assertEqual(status_code, 404)

        status_code, _, _ = self.request(
            "POST",
            event_path,
            {"event_type": "FACE_MISSING"},
            token=candidate_one_token,
        )
        self.assertEqual(status_code, 201)

        status_code, response_headers, _ = self.request(
            "POST",
            event_path,
            {"event_type": "FACE_MISSING"},
            token=candidate_one_token,
        )
        self.assertEqual(status_code, 429)
        self.assertEqual(response_headers["retry-after"], "5")

        for event_type in ("TAB_HIDDEN", "WINDOW_BLUR", "CAMERA_UNAVAILABLE"):
            status_code, _, _ = self.request(
                "POST",
                event_path,
                {"event_type": event_type},
                token=candidate_one_token,
            )
            self.assertEqual(status_code, 201)

        face_metrics = {
            "batch_id": str(uuid4()),
            "total_samples": 20,
            "face_present_samples": 18,
        }
        face_metrics_path = f"/sessions/{session_id}/face-metrics"
        status_code, _, _ = self.request(
            "POST",
            face_metrics_path,
            face_metrics,
            token=candidate_two_token,
        )
        self.assertEqual(status_code, 404)

        status_code, _, metrics = self.request(
            "POST",
            face_metrics_path,
            face_metrics,
            token=candidate_one_token,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(metrics["face_presence_ratio"], 0.9)
        self.assertEqual(metrics["total_samples"], 20)

        status_code, _, retry_metrics = self.request(
            "POST",
            face_metrics_path,
            face_metrics,
            token=candidate_one_token,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(retry_metrics["total_samples"], 20)

        report_path = f"/sessions/{session_id}/report"
        status_code, _, _ = self.request(
            "GET",
            report_path,
            token=candidate_one_token,
        )
        self.assertEqual(status_code, 403)

        status_code, _, report = self.request("GET", report_path, token=admin_token)
        self.assertEqual(status_code, 200)
        self.assertEqual(report["total_events"], 4)
        self.assertEqual(report["event_counts"]["FACE_MISSING"], 1)
        self.assertEqual(report["event_counts"]["CAMERA_UNAVAILABLE"], 1)
        self.assertEqual(report["face_presence_ratio"], 0.9)

        status_code, _, paused = self.request(
            "POST",
            f"/sessions/{session_id}/pause",
            token=candidate_one_token,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(paused["status"], "PAUSED")

        status_code, _, _ = self.request(
            "POST",
            event_path,
            {"event_type": "CAMERA_UNAVAILABLE"},
            token=candidate_one_token,
        )
        self.assertEqual(status_code, 400)

        status_code, _, resumed = self.request(
            "POST",
            f"/sessions/{session_id}/resume",
            token=candidate_one_token,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(resumed["status"], "IN_PROGRESS")

        status_code, _, submitted = self.request(
            "POST",
            f"/sessions/{session_id}/submit",
            token=candidate_one_token,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(submitted["status"], "SUBMITTED")

        status_code, _, _ = self.request(
            "POST",
            event_path,
            {"event_type": "CAMERA_UNAVAILABLE"},
            token=candidate_one_token,
        )
        self.assertEqual(status_code, 400)

        status_code, _, final_report = self.request(
            "GET",
            report_path,
            token=admin_token,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(final_report["session_status"], "SUBMITTED")
        self.assertEqual(final_report["total_events"], 4)

        status_code, _, _ = self.request("GET", "/admin/analytics")
        self.assertEqual(status_code, 401)

        status_code, _, analytics = self.request(
            "GET",
            "/admin/analytics",
            token=admin_token,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(analytics["session_count"], 1)
        self.assertEqual(analytics["submitted_count"], 1)
        self.assertEqual(len(analytics["recent_sessions"]), 1)
        self.assertEqual(analytics["recent_sessions"][0]["session_id"], session_id)
        self.assertIn("cluster_id", analytics["recent_sessions"][0])
        self.assertEqual(
            sum(analytics["event_frequency_heatmap"]["session_counts"].values()),
            1,
        )
        self.assertEqual(
            sum(
                cluster["session_count"]
                for cluster in analytics["clusters"]["profiles"]
            ),
            1,
        )
        self.assertEqual(
            sum(
                item["session_count"]
                for item in analytics["integrity_score_distribution"]
            ),
            1,
        )

        status_code, _, _ = self.request("GET", "/admin/ai-demo/Low")
        self.assertEqual(status_code, 401)
        synthetic_report = IntegrityAIReport(
            summary="Synthetic local-model test report.",
            observations=["Generated test profile only."],
            limitations=["Face checks are sampled."],
            recommended_review="A human reviewer should confirm the context.",
        )
        with patch(
            "app.routes.ai_demo.get_ollama_model",
            return_value="llama3.2:3b",
        ), patch(
            "app.routes.ai_demo.generate_synthetic_integrity_report",
            return_value=synthetic_report,
        ):
            status_code, _, demo_report = self.request(
                "GET",
                "/admin/ai-demo/Low",
                token=admin_token,
            )
        self.assertEqual(status_code, 200)
        self.assertEqual(demo_report["generation_mode"], "ollama")
        self.assertEqual(demo_report["generation_model"], "llama3.2:3b")
        self.assertEqual(demo_report["profile"]["profile_type"], "synthetic_demo")

        session_ai_path = f"/admin/ai-demo/session/{session_id}"
        status_code, _, _ = self.request("POST", session_ai_path)
        self.assertEqual(status_code, 401)
        session_report = IntegrityAIReport(
            summary="Review the supplied monitoring evidence.",
            observations=["Four monitoring events were recorded."],
            limitations=["Face presence is based on sampled checks."],
            recommended_review="A human reviewer should confirm the context.",
        )
        with patch(
            "app.routes.ai_demo.get_local_ollama_model",
            return_value="llama3.2:3b",
        ), patch(
            "app.routes.ai_demo.generate_session_integrity_report",
            return_value=session_report,
        ) as generate_report:
            status_code, _, actual_report = self.request(
                "POST",
                session_ai_path,
                token=admin_token,
            )
        self.assertEqual(status_code, 200)
        self.assertEqual(actual_report["session_id"], session_id)
        self.assertEqual(actual_report["generation_mode"], "ollama_local")
        self.assertEqual(actual_report["profile"]["total_events"], 4)
        self.assertEqual(actual_report["profile"]["face_presence_ratio"], 0.9)
        self.assertEqual(actual_report["profile"]["session_status"], "SUBMITTED")
        sent_profile = generate_report.call_args.args[0]
        self.assertIsInstance(sent_profile, SessionIntegrityProfile)
        self.assertNotIn("session_id", sent_profile.model_dump())
        self.assertNotIn("candidate_id", sent_profile.model_dump())

        with patch("app.routes.ai_demo.get_local_ollama_model") as get_local_model:
            status_code, _, _ = self.request(
                "POST",
                "/admin/ai-demo/session/999",
                token=admin_token,
            )
        self.assertEqual(status_code, 404)
        get_local_model.assert_not_called()

    def test_high_risk_alert_screenshot_and_two_day_retention(self):
        candidate_token = self.login_candidate(
            "candidate1@example.com",
            "candidate-one-pass",
        )
        status_code, _, admin_login = self.request(
            "POST",
            "/auth/admin-login",
            {"username": "invigilator", "password": "admin-test-pass"},
        )
        self.assertEqual(status_code, 200)
        admin_token = admin_login["access_token"]

        status_code, _, session = self.request(
            "POST",
            "/sessions/start",
            token=candidate_token,
        )
        self.assertEqual(status_code, 200)
        session_id = session["id"]
        with self.session_factory() as db:
            db.add_all(
                [
                    MonitoringEvent(session_id=session_id, event_type="FACE_MISSING"),
                    MonitoringEvent(session_id=session_id, event_type="FACE_MISSING"),
                    MonitoringEvent(session_id=session_id, event_type="TAB_HIDDEN"),
                ]
            )
            db.commit()

        status_code, _, event_result = self.request(
            "POST",
            f"/sessions/{session_id}/events",
            {"event_type": "WINDOW_BLUR"},
            token=candidate_token,
        )
        self.assertEqual(status_code, 201)
        self.assertEqual(event_result["risk_label"], "High")
        self.assertEqual(event_result["session_status"], "DISQUALIFIED")
        alert_id = event_result["alert_id"]
        self.assertIsNotNone(alert_id)

        status_code, _, _ = self.request("GET", "/admin/alerts")
        self.assertEqual(status_code, 401)
        status_code, _, alerts = self.request(
            "GET",
            "/admin/alerts",
            token=admin_token,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(len(alerts), 1)
        self.assertEqual(alerts[0]["id"], alert_id)
        self.assertFalse(alerts[0]["evidence_available"])

        boundary = "exam-evidence-boundary"

        def multipart_body(image, media_type="image/jpeg"):
            return (
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="file"; filename="evidence.jpg"\r\n'
                f"Content-Type: {media_type}\r\n\r\n"
            ).encode("ascii") + image + f"\r\n--{boundary}--\r\n".encode("ascii")

        upload_path = (
            f"/sessions/{session_id}/alerts/{alert_id}/evidence"
        )
        multipart_type = f"multipart/form-data; boundary={boundary}"
        status_code, _, _ = self.request(
            "POST",
            upload_path,
            token=candidate_token,
            raw_body=multipart_body(b"not-a-jpeg"),
            content_type=multipart_type,
        )
        self.assertEqual(status_code, 415)

        image = b"\xff\xd8\xffsynthetic-jpeg-evidence"
        status_code, _, uploaded = self.request(
            "POST",
            upload_path,
            token=candidate_token,
            raw_body=multipart_body(image),
            content_type=multipart_type,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(uploaded["size_bytes"], len(image))
        evidence_id = uploaded["evidence_id"]

        status_code, _, duplicate = self.request(
            "POST",
            upload_path,
            token=candidate_token,
            raw_body=multipart_body(image),
            content_type=multipart_type,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(duplicate["evidence_id"], evidence_id)

        with self.session_factory() as db:
            evidence = db.query(AlertEvidence).filter(
                AlertEvidence.id == evidence_id
            ).one()
            self.assertNotEqual(evidence.encrypted_content, image)
            self.assertEqual(evidence.sha256, hashlib.sha256(image).hexdigest())
            expiry = evidence.expires_at.replace(tzinfo=timezone.utc)
            remaining = expiry - datetime.now(timezone.utc)
            self.assertAlmostEqual(remaining.total_seconds(), 2 * 24 * 60 * 60, delta=5)

        status_code, _, _ = self.request(
            "GET",
            f"/admin/alerts/{alert_id}/evidence",
        )
        self.assertEqual(status_code, 401)
        status_code, response_headers, retrieved_image = self.request(
            "GET",
            f"/admin/alerts/{alert_id}/evidence",
            token=admin_token,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(retrieved_image, image)
        self.assertEqual(response_headers["cache-control"], "no-store")

        status_code, _, updated_alert = self.request(
            "PATCH",
            f"/admin/alerts/{alert_id}",
            {"status": "REVIEWED"},
            token=admin_token,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(updated_alert["status"], "REVIEWED")

        with self.session_factory() as db:
            evidence = db.query(AlertEvidence).filter(
                AlertEvidence.id == evidence_id
            ).one()
            evidence.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
            db.commit()

        status_code, _, _ = self.request(
            "GET",
            f"/admin/alerts/{alert_id}/evidence",
            token=admin_token,
        )
        self.assertEqual(status_code, 404)
        with self.session_factory() as db:
            self.assertIsNone(
                db.query(AlertEvidence).filter(
                    AlertEvidence.id == evidence_id
                ).first()
            )

    def test_face_metrics_disqualification_creates_high_risk_alert(self):
        candidate_token = self.login_candidate(
            "candidate1@example.com",
            "candidate-one-pass",
        )
        status_code, _, session = self.request(
            "POST",
            "/sessions/start",
            token=candidate_token,
        )
        self.assertEqual(status_code, 200)
        session_id = session["id"]
        with self.session_factory() as db:
            db.add_all(
                [
                    MonitoringEvent(session_id=session_id, event_type="FACE_MISSING")
                    for _ in range(3)
                ]
            )
            db.commit()

        status_code, _, metrics = self.request(
            "POST",
            f"/sessions/{session_id}/face-metrics",
            {
                "batch_id": str(uuid4()),
                "total_samples": 10,
                "face_present_samples": 0,
            },
            token=candidate_token,
        )
        self.assertEqual(status_code, 200)
        self.assertEqual(metrics["risk_label"], "High")
        self.assertEqual(metrics["session_status"], "DISQUALIFIED")
        self.assertIsNotNone(metrics["alert_id"])


if __name__ == "__main__":
    unittest.main()
