
from typing import cast

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy.orm import Session

from app.database.database import get_db
from app.models.candidate import Candidate
from app.schemas.candidate import CandidateCreate
from app.core.security import create_access_token, get_current_candidate_id, hash_password
from app.services.camera import save_registration_photo

MAX_REGISTRATION_PHOTO_BYTES = 2 * 1024 * 1024

router = APIRouter(
    prefix="/candidates",
    tags=["Candidates"]
)


@router.post("/register")
def register_candidate(
    candidate: CandidateCreate,
    db: Session = Depends(get_db)
):

    # Check whether email already exists
    existing_candidate = db.query(Candidate).filter(
        Candidate.email == candidate.email
    ).first()

    if existing_candidate:
        raise HTTPException(
            status_code=409,
            detail="Email already registered"
        )

    # Hash the password
    hashed_password = hash_password(candidate.password)

    # Create candidate object
    new_candidate = Candidate(
        name=candidate.name,
        email=candidate.email,
        password_hash=hashed_password
    )

    # Save candidate in database
    db.add(new_candidate)
    db.commit()
    db.refresh(new_candidate)

    return {
        "message": "Candidate registered successfully",
        "candidate_id": new_candidate.id,
        "name": new_candidate.name,
        "email": new_candidate.email,
        "access_token": create_access_token(cast(int, new_candidate.id), role="candidate"),
        "token_type": "bearer",
    }


@router.post("/{candidate_id}/capture-photo")
async def capture_candidate_photo(
    candidate_id: int,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_candidate_id: int = Depends(get_current_candidate_id),
):
    if candidate_id != current_candidate_id:
        raise HTTPException(
            status_code=404,
            detail="Candidate not found"
        )

    # 1. Verify candidate exists in SQLite
    candidate = db.query(Candidate).filter(Candidate.id == candidate_id).first()
    if not candidate:
        raise HTTPException(
            status_code=404,
            detail="Candidate not found"
        )

    if file.content_type != "image/jpeg":
        await file.close()
        raise HTTPException(
            status_code=415,
            detail="Registration photo must be a JPEG image.",
        )

    try:
        image_bytes = await file.read(MAX_REGISTRATION_PHOTO_BYTES + 1)
    finally:
        await file.close()
    if not image_bytes:
        raise HTTPException(status_code=400, detail="Registration photo is empty.")
    if len(image_bytes) > MAX_REGISTRATION_PHOTO_BYTES:
        raise HTTPException(
            status_code=413,
            detail="Registration photo exceeds 2 MB.",
        )
    if not image_bytes.startswith(b"\xff\xd8\xff"):
        raise HTTPException(
            status_code=415,
            detail="Image content does not match the declared file type.",
        )

    try:
        photo_path = save_registration_photo(candidate_id, image_bytes)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    candidate.photo_path = photo_path
    db.commit()
    db.refresh(candidate)

    return {
        "message": "Candidate photo captured successfully",
        "candidate_id": candidate.id,
        "photo_path": candidate.photo_path.rsplit("/", 1)[-1].rsplit("\\", 1)[-1],
    }