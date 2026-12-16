from datetime import datetime, timezone
from typing import cast

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import get_current_admin_id, get_current_candidate_id
from app.database.database import get_db
from app.models.alert_evidence import AlertEvidence
from app.models.exam_session import ExamSession
from app.models.integrity_alert import IntegrityAlert
from app.schemas.alert import (
    AlertEvidenceUploadResponse,
    AlertStatusUpdate,
    IntegrityAlertResponse,
)
from app.services.evidence_storage import (
    MAX_EVIDENCE_BYTES,
    EvidenceEncryptionKeyMissing,
    decrypt_evidence,
    delete_expired_evidence,
    encrypt_evidence,
    evidence_expiry_time,
)

admin_router = APIRouter(
    prefix="/admin/alerts",
    tags=["Admin Alerts"],
    dependencies=[Depends(get_current_admin_id)],
)
candidate_evidence_router = APIRouter(
    prefix="/sessions",
    tags=["Alert Evidence"],
)


@admin_router.get("", response_model=list[IntegrityAlertResponse])
def list_alerts(db: Session = Depends(get_db)):
    delete_expired_evidence(db)
    alerts = (
        db.query(IntegrityAlert)
        .order_by(IntegrityAlert.created_at.desc(), IntegrityAlert.id.desc())
        .all()
    )
    evidence_by_alert = {
        evidence.alert_id: evidence
        for evidence in (
            db.query(AlertEvidence)
            .filter(
                AlertEvidence.alert_id.in_([alert.id for alert in alerts])
            )
            .all()
            if alerts
            else []
        )
    }

    return [
        {
            "id": alert.id,
            "session_id": alert.session_id,
            "trigger_event_type": alert.trigger_event_type,
            "integrity_score": alert.integrity_score,
            "risk_label": alert.risk_label,
            "status": alert.status,
            "created_at": alert.created_at,
            "evidence_available": alert.id in evidence_by_alert,
            "evidence_expires_at": (
                evidence_by_alert[alert.id].expires_at
                if alert.id in evidence_by_alert
                else None
            ),
        }
        for alert in alerts
    ]


@admin_router.patch(
    "/{alert_id}",
    response_model=IntegrityAlertResponse,
)
def update_alert_status(
    alert_id: int,
    payload: AlertStatusUpdate,
    db: Session = Depends(get_db),
):
    alert = db.query(IntegrityAlert).filter(
        IntegrityAlert.id == alert_id
    ).first()
    if alert is None:
        raise HTTPException(status_code=404, detail="Alert not found")

    alert.status = payload.status
    db.commit()
    db.refresh(alert)
    evidence = db.query(AlertEvidence).filter(
        AlertEvidence.alert_id == alert.id
    ).first()
    return {
        "id": alert.id,
        "session_id": alert.session_id,
        "trigger_event_type": alert.trigger_event_type,
        "integrity_score": alert.integrity_score,
        "risk_label": alert.risk_label,
        "status": alert.status,
        "created_at": alert.created_at,
        "evidence_available": evidence is not None,
        "evidence_expires_at": evidence.expires_at if evidence else None,
    }


@admin_router.get("/{alert_id}/evidence")
def get_alert_evidence(
    alert_id: int,
    db: Session = Depends(get_db),
):
    delete_expired_evidence(db)
    evidence = db.query(AlertEvidence).filter(
        AlertEvidence.alert_id == alert_id
    ).first()
    if evidence is None:
        raise HTTPException(status_code=404, detail="Evidence not found or expired")

    try:
        content = decrypt_evidence(evidence)
    except EvidenceEncryptionKeyMissing as error:
        raise HTTPException(status_code=503, detail=str(error)) from error

    return Response(
        content=content,
        media_type=evidence.media_type,
        headers={
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline; filename=alert-evidence",
        },
    )


@candidate_evidence_router.post(
    "/{session_id}/alerts/{alert_id}/evidence",
    response_model=AlertEvidenceUploadResponse,
)
async def upload_alert_evidence(
    session_id: int,
    alert_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_candidate_id: int = Depends(get_current_candidate_id),
):
    session = cast(
        ExamSession | None,
        db.query(ExamSession).filter(
            ExamSession.id == session_id,
            ExamSession.candidate_id == current_candidate_id,
        ).first(),
    )
    if session is None:
        raise HTTPException(status_code=404, detail="Session not found")

    alert = db.query(IntegrityAlert).filter(
        IntegrityAlert.id == alert_id,
        IntegrityAlert.session_id == session_id,
    ).first()
    if alert is None:
        raise HTTPException(status_code=404, detail="Alert not found")
    if alert.risk_label != "High":
        raise HTTPException(status_code=403, detail="Evidence is only accepted for high-risk alerts")

    delete_expired_evidence(db)
    existing = db.query(AlertEvidence).filter(
        AlertEvidence.alert_id == alert_id
    ).first()
    if existing is not None:
        return {
            "alert_id": alert_id,
            "evidence_id": existing.id,
            "size_bytes": existing.size_bytes,
            "expires_at": existing.expires_at,
        }

    media_type = file.content_type
    if media_type not in {"image/jpeg", "image/png"}:
        await file.close()
        raise HTTPException(
            status_code=415,
            detail="Evidence must be a JPEG or PNG image.",
        )

    try:
        content = await file.read(MAX_EVIDENCE_BYTES + 1)
    finally:
        await file.close()
    if not content:
        raise HTTPException(status_code=400, detail="Evidence image is empty.")
    if len(content) > MAX_EVIDENCE_BYTES:
        raise HTTPException(status_code=413, detail="Evidence image exceeds 2 MB.")

    valid_image = (
        media_type == "image/jpeg" and content.startswith(b"\xff\xd8\xff")
    ) or (
        media_type == "image/png"
        and content.startswith(b"\x89PNG\r\n\x1a\n")
    )
    if not valid_image:
        raise HTTPException(
            status_code=415,
            detail="Image content does not match the declared file type.",
        )

    try:
        encrypted_content, digest = encrypt_evidence(content)
    except EvidenceEncryptionKeyMissing as error:
        raise HTTPException(status_code=503, detail=str(error)) from error

    evidence = AlertEvidence(
        alert_id=alert_id,
        encrypted_content=encrypted_content,
        sha256=digest,
        media_type=media_type,
        size_bytes=len(content),
        expires_at=evidence_expiry_time(datetime.now(timezone.utc)),
    )
    db.add(evidence)
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        existing = db.query(AlertEvidence).filter(
            AlertEvidence.alert_id == alert_id
        ).first()
        if existing is None:
            raise HTTPException(
                status_code=409,
                detail="Evidence upload conflicted with another database update.",
            ) from error
        return {
            "alert_id": alert_id,
            "evidence_id": existing.id,
            "size_bytes": existing.size_bytes,
            "expires_at": existing.expires_at,
        }
    db.refresh(evidence)
    return {
        "alert_id": alert_id,
        "evidence_id": evidence.id,
        "size_bytes": evidence.size_bytes,
        "expires_at": evidence.expires_at,
    }
