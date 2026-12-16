import json
import os
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from dotenv import load_dotenv
from pydantic import ValidationError

from app.schemas.ai_report import IntegrityAIReport, SyntheticIntegrityProfile

load_dotenv()


class OllamaUnavailable(RuntimeError):
    pass


class OllamaResponseError(RuntimeError):
    pass


def _request_ollama(path: str, payload: dict[str, Any] | None = None) -> Any:
    base_url = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
    body = None if payload is None else json.dumps(payload).encode("utf-8")
    request = Request(
        f"{base_url}{path}",
        data=body,
        headers={"Content-Type": "application/json"},
        method="GET" if body is None else "POST",
    )

    try:
        with urlopen(request, timeout=180) as response:
            return json.loads(response.read().decode("utf-8"))
    except HTTPError as error:
        detail = error.read().decode("utf-8", errors="replace").strip()
        raise OllamaResponseError(
            f"Ollama returned HTTP {error.code}: {detail or error.reason}"
        ) from error
    except (URLError, TimeoutError) as error:
        raise OllamaUnavailable(
            "Could not connect to Ollama. Start Ollama and check OLLAMA_BASE_URL."
        ) from error
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise OllamaResponseError("Ollama returned an invalid JSON response.") from error


def get_ollama_model() -> str:
    configured_model = os.getenv("OLLAMA_MODEL", "").strip()
    if configured_model:
        return configured_model

    catalog = _request_ollama("/api/tags")
    models = catalog.get("models") if isinstance(catalog, dict) else None
    if not isinstance(models, list):
        raise OllamaResponseError("Ollama's model catalog response is invalid.")

    local_models = []
    cloud_models = []
    for model in models:
        if not isinstance(model, dict):
            continue
        name = model.get("name")
        if not isinstance(name, str) or not name:
            continue
        if model.get("remote_host") or name.endswith(":cloud"):
            cloud_models.append(name)
        else:
            local_models.append(name)

    if not local_models:
        detail = (
            f" Cloud-only models found: {', '.join(cloud_models)}."
            if cloud_models
            else ""
        )
        raise OllamaUnavailable(
            "No local Ollama model is installed. Pull a local model, for example "
            "`ollama pull llama3.2:3b`, or set OLLAMA_MODEL to an installed model."
            f"{detail}"
        )

    return local_models[0]


def format_synthetic_report_prompt(
    profile: SyntheticIntegrityProfile,
) -> str:
    return (
        "Write an advisory report for a synthetic exam-monitoring demonstration. "
        "The profile is generated test data, not a real candidate. Explain the "
        "score and event pattern plainly. Do not claim misconduct or infer intent. "
        "State that the rule-based score is not proof and recommend human review. "
        "Mention that face presence comes from sampled checks. Return only a JSON "
        "object matching this report schema:\n"
        f"{json.dumps(IntegrityAIReport.model_json_schema(), sort_keys=True)}\n"
        "Synthetic profile:\n"
        f"{profile.model_dump_json(exclude={'profile_type'})}"
    )


def generate_synthetic_integrity_report(
    profile: SyntheticIntegrityProfile,
    model: str,
) -> IntegrityAIReport:
    response = _request_ollama(
        "/api/chat",
        {
            "model": model,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "You produce concise, evidence-grounded reports from "
                        "synthetic exam-monitoring data only. Do not infer intent."
                    ),
                },
                {
                    "role": "user",
                    "content": format_synthetic_report_prompt(profile),
                },
            ],
            "format": IntegrityAIReport.model_json_schema(),
            "stream": False,
            "options": {"temperature": 0, "num_predict": 500},
        },
    )

    message = response.get("message") if isinstance(response, dict) else None
    content = message.get("content") if isinstance(message, dict) else None
    if not isinstance(content, str):
        raise OllamaResponseError("Ollama response did not contain report text.")

    try:
        return IntegrityAIReport.model_validate_json(content)
    except ValidationError as error:
        raise OllamaResponseError(
            "Ollama returned a report that did not match the required schema."
        ) from error
