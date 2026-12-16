import unittest
from typing import cast
from uuid import uuid4

from fastapi import HTTPException
from fastapi.routing import APIRoute
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database.database import Base
from app.models.candidate import Candidate
from app.models.exam_session import ExamSession
from app.models.monitoring_event import MonitoringEvent
from app.models.session_face_metric import SessionFaceMetric
from app.core.security import get_current_admin_id
from app.routes.exam_session import submit_session
from app.routes.monitoring_event import (
    get_session_report,
    record_event,
    record_face_metrics,
    router,
)
from app.schemas.face_metric import FaceMetricsBatchCreate
from app.schemas.monitoring_event import (
    MonitoringEventCreate,
    SessionMonitoringReport,
)


class MonitoringReportTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(self.engine)
        self.db = sessionmaker(bind=self.engine)()

        candidate = Candidate(
            name="Report Test",
            email="report-test@example.com",
            password_hash="test-hash",
        )
        self.db.add(candidate)
        self.db.flush()

        session = ExamSession(candidate_id=candidate.id, status="IN_PROGRESS")
        self.db.add(session)
        self.db.flush()
        self.session_id = cast(int, session.id)

        self.db.add_all(
            [
                MonitoringEvent(session_id=session.id, event_type="TAB_HIDDEN"),
                MonitoringEvent(session_id=session.id, event_type="FACE_MISSING"),
                MonitoringEvent(
                    session_id=session.id,
                    event_type="CAMERA_UNAVAILABLE",
                ),
            ]
        )
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_report_contains_full_counts_score_and_timeline(self):
        report_data = get_session_report(self.session_id, self.db)
        report = SessionMonitoringReport(**report_data)

        self.assertEqual(report.total_events, 3)
        self.assertEqual(report.event_counts["TAB_HIDDEN"], 1)
        self.assertEqual(report.event_counts["FACE_MISSING"], 1)
        self.assertEqual(report.event_counts["CAMERA_UNAVAILABLE"], 1)
        self.assertEqual(report.integrity_score, 75)
        self.assertEqual(report.score_penalties["CAMERA_UNAVAILABLE"], 0)
        self.assertEqual(len(report.events), 3)
        self.assertEqual(report.session_status, "IN_PROGRESS")
        self.assertIsNone(report.face_presence_ratio)

    def test_face_metrics_are_aggregated_and_retries_are_idempotent(self):
        payload = FaceMetricsBatchCreate(
            batch_id=uuid4(),
            total_samples=20,
            face_present_samples=15,
        )

        first_result = record_face_metrics(
            self.session_id,
            payload,
            self.db,
            1,
        )
        retry_result = record_face_metrics(
            self.session_id,
            payload,
            self.db,
            1,
        )

        self.assertEqual(first_result["total_samples"], 20)
        self.assertEqual(first_result["face_present_samples"], 15)
        self.assertEqual(first_result["face_presence_ratio"], 0.75)
        self.assertEqual(retry_result["total_samples"], 20)
        self.assertEqual(
            self.db.query(SessionFaceMetric)
            .filter(SessionFaceMetric.session_id == self.session_id)
            .count(),
            1,
        )

        report = get_session_report(self.session_id, self.db)
        self.assertEqual(report["face_presence_ratio"], 0.75)
        self.assertEqual(report["total_samples"], 20)

    def test_face_metrics_reject_impossible_counts_and_other_candidates(self):
        invalid_counts = FaceMetricsBatchCreate(
            batch_id=uuid4(),
            total_samples=2,
            face_present_samples=3,
        )
        with self.assertRaises(HTTPException) as error:
            record_face_metrics(self.session_id, invalid_counts, self.db, 1)
        self.assertEqual(error.exception.status_code, 422)

        valid_counts = FaceMetricsBatchCreate(
            batch_id=uuid4(),
            total_samples=2,
            face_present_samples=1,
        )
        with self.assertRaises(HTTPException) as error:
            record_face_metrics(self.session_id, valid_counts, self.db, 999)
        self.assertEqual(error.exception.status_code, 404)

    def test_low_face_presence_reduces_score_and_disqualifies_session(self):
        payload = FaceMetricsBatchCreate(
            batch_id=uuid4(),
            total_samples=10,
            face_present_samples=0,
        )

        result = record_face_metrics(self.session_id, payload, self.db, 1)

        self.assertEqual(result["integrity_score"], 55)
        self.assertEqual(result["risk_label"], "High")
        self.assertEqual(result["session_status"], "DISQUALIFIED")
        self.assertEqual(result["face_presence_penalty"], 20)
        session = self.db.get(ExamSession, self.session_id)
        self.assertIsNotNone(session.end_time)

    def test_report_returns_not_found_for_unknown_session(self):
        with self.assertRaises(HTTPException) as error:
            get_session_report(999, self.db)

        self.assertEqual(error.exception.status_code, 404)

    def test_report_route_requires_admin_dependency(self):
        report_route = next(
            route
            for route in router.routes
            if isinstance(route, APIRoute)
            and route.path == "/sessions/{session_id}/report"
        )
        dependencies = {
            dependency.call
            for dependency in report_route.dependant.dependencies
        }

        self.assertIn(get_current_admin_id, dependencies)

    def test_repeated_event_type_is_rejected_during_cooldown(self):
        self.db.query(MonitoringEvent).delete()
        self.db.commit()
        payload = MonitoringEventCreate(event_type="TAB_HIDDEN")

        record_event(self.session_id, payload, self.db, 1)
        with self.assertRaises(HTTPException) as error:
            record_event(self.session_id, payload, self.db, 1)

        self.assertEqual(error.exception.status_code, 429)
        self.assertEqual(
            (error.exception.headers or {}).get("Retry-After"),
            "5",
        )

        different_event = record_event(
            self.session_id,
            MonitoringEventCreate(event_type="WINDOW_BLUR"),
            self.db,
            1,
        )
        self.assertEqual(different_event["event_type"], "WINDOW_BLUR")

    def test_score_at_threshold_disqualifies_and_cannot_be_submitted(self):
        self.db.query(MonitoringEvent).delete()
        self.db.add_all(
            [
                MonitoringEvent(
                    session_id=self.session_id,
                    event_type="FACE_MISSING",
                ),
                MonitoringEvent(
                    session_id=self.session_id,
                    event_type="FACE_MISSING",
                ),
                MonitoringEvent(
                    session_id=self.session_id,
                    event_type="TAB_HIDDEN",
                ),
            ]
        )
        self.db.commit()

        result = record_event(
            self.session_id,
            MonitoringEventCreate(event_type="CAMERA_UNAVAILABLE"),
            self.db,
            1,
        )

        self.assertEqual(result["integrity_score"], 60)
        self.assertEqual(result["session_status"], "DISQUALIFIED")
        report = get_session_report(self.session_id, self.db)
        self.assertEqual(report["session_status"], "DISQUALIFIED")
        self.assertEqual(report["integrity_score"], 60)

        session = self.db.get(ExamSession, self.session_id)
        self.assertIsNotNone(session.end_time)
        with self.assertRaises(HTTPException) as error:
            submit_session(self.session_id, self.db, 1)

        self.assertEqual(error.exception.status_code, 400)


if __name__ == "__main__":
    unittest.main()
