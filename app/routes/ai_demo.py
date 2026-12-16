from typing import Literal

from fastapi import APIRouter, Depends, HTTPException

from app.core.security import get_current_admin_id
from app.schemas.ai_report import SyntheticAIReportResponse
from app.services.integrity_report_agent import (
    OllamaResponseError,
    OllamaUnavailable,
    generate_synthetic_integrity_report,
    get_ollama_model,
)
from app.services.synthetic_report_profiles import build_synthetic_integrity_profile

router = APIRouter(
    prefix="/admin/ai-demo",
    tags=["Synthetic AI Report Demo"],
    dependencies=[Depends(get_current_admin_id)],
)


@router.get(
    "/{scenario}",
    response_model=SyntheticAIReportResponse,
)
def get_synthetic_ai_report(
    scenario: Literal["Low", "Medium", "High"],
):
    profile = build_synthetic_integrity_profile(scenario)
    try:
        model = get_ollama_model()
        report = generate_synthetic_integrity_report(profile, model)
    except OllamaUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    except OllamaResponseError as error:
        raise HTTPException(status_code=502, detail=str(error)) from error

    return {
        "profile": profile,
        "report": report,
        "generation_mode": "ollama",
        "generation_model": model,
    }
