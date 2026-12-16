import hashlib
import logging
import os
from datetime import datetime, timedelta, timezone
from threading import Event

from cryptography.fernet import Fernet, InvalidToken
from dotenv import load_dotenv
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.database.database import SessionLocal
from app.models.alert_evidence import AlertEvidence

logger = logging.getLogger(__name__)
EVIDENCE_RETENTION_DAYS = 2
MAX_EVIDENCE_BYTES = 2 * 1024 * 1024
EVIDENCE_CLEANUP_INTERVAL_SECONDS = 60 * 60


class EvidenceEncryptionKeyMissing(RuntimeError):
    pass


def get_evidence_cipher() -> Fernet:
    load_dotenv()
    key = os.getenv("EVIDENCE_ENCRYPTION_KEY", "").strip()
    if not key:
        raise EvidenceEncryptionKeyMissing(
            "Evidence encryption is not configured. Set "
            "EVIDENCE_ENCRYPTION_KEY in the project .env file."
        )
    try:
        return Fernet(key.encode("ascii"))
    except (UnicodeEncodeError, ValueError) as error:
        raise EvidenceEncryptionKeyMissing(
            "EVIDENCE_ENCRYPTION_KEY must be a valid Fernet key."
        ) from error


def encrypt_evidence(content: bytes) -> tuple[bytes, str]:
    cipher = get_evidence_cipher()
    return cipher.encrypt(content), hashlib.sha256(content).hexdigest()


def decrypt_evidence(evidence: AlertEvidence) -> bytes:
    try:
        content = get_evidence_cipher().decrypt(evidence.encrypted_content)
    except InvalidToken as error:
        raise EvidenceEncryptionKeyMissing(
            "Stored evidence cannot be decrypted. Check EVIDENCE_ENCRYPTION_KEY."
        ) from error

    if hashlib.sha256(content).hexdigest() != evidence.sha256:
        raise EvidenceEncryptionKeyMissing(
            "Stored evidence integrity check failed."
        )
    return content


def delete_expired_evidence(
    db: Session,
    now: datetime | None = None,
) -> int:
    expiry_time = now or datetime.now(timezone.utc)
    deleted_count = (
        db.query(AlertEvidence)
        .filter(AlertEvidence.expires_at <= expiry_time)
        .delete(synchronize_session=False)
    )
    db.commit()
    return int(deleted_count)


def evidence_expiry_time(now: datetime | None = None) -> datetime:
    created_at = now or datetime.now(timezone.utc)
    return created_at + timedelta(days=EVIDENCE_RETENTION_DAYS)


def run_evidence_retention_worker(stop_event: Event) -> None:
    while not stop_event.wait(EVIDENCE_CLEANUP_INTERVAL_SECONDS):
        try:
            with SessionLocal() as db:
                deleted_count = delete_expired_evidence(db)
                if deleted_count:
                    logger.info("Expired %s evidence image(s).", deleted_count)
        except SQLAlchemyError:
            logger.exception("Could not remove expired evidence images.")
