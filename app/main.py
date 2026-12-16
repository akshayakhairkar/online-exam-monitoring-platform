import asyncio
from contextlib import asynccontextmanager
from threading import Event, Thread

from fastapi import FastAPI

# Database configuration and models
from app.database.database import Base, SessionLocal, engine
from app.models.candidate import Candidate
from app.models.exam_session import ExamSession
from app.models.alert_evidence import AlertEvidence
from app.models.integrity_alert import IntegrityAlert

# Route handlers
from app.routes.candidate import router as candidate_router
from app.routes.auth import router as auth_router
from app.routes.exam_session import router as session_router
from app.models.admin import Admin
from fastapi.middleware.cors import CORSMiddleware

from app.models.monitoring_event import MonitoringEvent
from app.models.session_face_metric import SessionFaceMetric
from app.routes.monitoring_event import router as monitoring_event_router
from app.routes.analytics import router as analytics_router
from app.routes.ai_demo import router as ai_demo_router
from app.routes.alerts import (
    admin_router as alerts_admin_router,
    candidate_evidence_router,
)
from app.services.evidence_storage import (
    delete_expired_evidence,
    run_evidence_retention_worker,
)


@asynccontextmanager
async def lifespan(application):
    with SessionLocal() as db:
        delete_expired_evidence(db)

    stop_event = Event()
    retention_thread = Thread(
        target=run_evidence_retention_worker,
        args=(stop_event,),
        daemon=True,
    )
    retention_thread.start()
    try:
        yield
    finally:
        stop_event.set()
        await asyncio.to_thread(retention_thread.join, 5)


# ---------------------------------------------------------------------------
# FastAPI Application Setup
# ---------------------------------------------------------------------------
app = FastAPI(
    title="Online Exam Monitoring & Integrity Analytics Platform",
    description="Online Exam Monitoring & Integrity Analytics Platform",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:5174",
        "http://127.0.0.1:5174",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
# ---------------------------------------------------------------------------
# Database Table Initialization
# ---------------------------------------------------------------------------
# Inspects all imported SQLAlchemy models and creates tables in SQLite if missing
Base.metadata.create_all(bind=engine)

# ---------------------------------------------------------------------------
# Router Registration
# ---------------------------------------------------------------------------
# Mount candidate registration routes (prefix: /candidates)
app.include_router(candidate_router)

# Mount authentication & login routes (prefix: /auth)
app.include_router(auth_router)
app.include_router(session_router)
app.include_router(monitoring_event_router)
app.include_router(analytics_router)
app.include_router(ai_demo_router)
app.include_router(alerts_admin_router)
app.include_router(candidate_evidence_router)
# ---------------------------------------------------------------------------
# Root & Health Endpoints
# ---------------------------------------------------------------------------
@app.get("/")
def home():
    """Welcome endpoint to confirm API is running."""
    return {
        "message": "Welcome to ExamGuard",
        "status": "Running"
    }


@app.get("/health")
def health():
    """Health check endpoint for monitoring."""
    return {
        "status": "Healthy"
    }