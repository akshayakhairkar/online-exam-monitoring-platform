import json
import ipaddress
import os
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

from dotenv import load_dotenv
import httpx
from langchain_core.exceptions import OutputParserException
from langchain_core.output_parsers import PydanticOutputParser
from langchain_core.prompts import ChatPromptTemplate
from langchain_ollama import ChatOllama
from pydantic import ValidationError

from app.schemas.ai_report import (
    IntegrityAIReport,
    SessionIntegrityProfile,
    SyntheticIntegrityProfile,
)

load_dotenv()


class OllamaUnavailable(RuntimeError):
    pass


class OllamaResponseError(RuntimeError):
    pass


def _ensure_local_ollama_endpoint(base_url: str) -> None:
    try:
        parsed_url = urlsplit(base_url)
        hostname = parsed_url.hostname
    except ValueError as error:
        raise OllamaUnavailable(
            "Candidate session reports require a local Ollama endpoint."
        ) from error

    is_loopback = hostname is not None and hostname.lower() == "localhost"
    if hostname is not None and not is_loopback:
        try:
            is_loopback = ipaddress.ip_address(hostname).is_loopback
        except ValueError:
            is_loopback = False

    if parsed_url.scheme not in {"http", "https"} or not is_loopback:
        raise OllamaUnavailable(
            "Candidate session data can only be sent to a local Ollama endpoint. "
            "Set OLLAMA_BASE_URL to http://127.0.0.1:11434."
        )


def _request_ollama(
    path: str,
    payload: dict[str, Any] | None = None,
    *,
    require_local: bool = False,
) -> Any:
    base_url = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
    if require_local:
        _ensure_local_ollama_endpoint(base_url)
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


def _available_ollama_models(require_local: bool = False) -> tuple[list[str], list[str]]:
    catalog = _request_ollama("/api/tags", require_local=require_local)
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

    return local_models, cloud_models


def _no_local_model_message(cloud_models: list[str]) -> str:
    detail = (
        f" Cloud-only models found: {', '.join(cloud_models)}."
        if cloud_models
        else ""
    )
    return (
        "No local Ollama model is installed. Pull a local model, for example "
        "`ollama pull llama3.2:3b`, or set OLLAMA_MODEL to an installed local model."
        f"{detail}"
    )


def get_ollama_model() -> str:
    configured_model = os.getenv("OLLAMA_MODEL", "").strip()
    if configured_model:
        return configured_model

    local_models, cloud_models = _available_ollama_models()
    if not local_models:
        raise OllamaUnavailable(_no_local_model_message(cloud_models))

    return local_models[0]


def get_local_ollama_model() -> str:
    local_models, cloud_models = _available_ollama_models(require_local=True)
    configured_model = os.getenv("OLLAMA_MODEL", "").strip()
    if configured_model:
        if configured_model in local_models:
            return configured_model
        if configured_model in cloud_models:
            raise OllamaUnavailable(
                "Candidate session reports cannot use an Ollama Cloud model. "
                "Select an installed local model in OLLAMA_MODEL."
            )
        raise OllamaUnavailable(
            "OLLAMA_MODEL must match an installed local Ollama model for session reports."
        )

    if not local_models:
        raise OllamaUnavailable(_no_local_model_message(cloud_models))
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


def format_session_integrity_prompt(
    profile: SessionIntegrityProfile,
) -> str:
    return (
        "Write an advisory report from this real exam session's minimized "
        "monitoring summary. Explain only the supplied observations and score "
        "calculation. Do not infer intent, accuse the candidate of misconduct, "
        "or invent events or explanations. Treat the rule-based score as a "
        "review signal, not proof. Face presence is based on sampled checks; if "
        "there are no samples, say face presence is unavailable. Recommend "
        "neutral human review of the evidence and context, not an automatic "
        "decision. Return only a JSON object matching this report schema:\n"
        f"{json.dumps(IntegrityAIReport.model_json_schema(), sort_keys=True)}\n"
        "Session monitoring summary (contains no candidate identity or session ID):\n"
        f"{profile.model_dump_json()}"
    )


def _build_integrity_report_chain(
    model: str,
    *,
    system_message: str,
    require_local: bool,
):
    base_url = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
    if require_local:
        _ensure_local_ollama_endpoint(base_url)

    parser = PydanticOutputParser(pydantic_object=IntegrityAIReport)
    prompt_template = ChatPromptTemplate.from_messages(
        [
            ("system", system_message),
            ("human", "{prompt}\n\n{format_instructions}"),
        ]
    )
    model_client = ChatOllama(
        base_url=base_url,
        model=model,
        temperature=0,
        format="json",
        client_kwargs={"timeout": 180},
    )
    return prompt_template | model_client | parser


def _generate_integrity_report(
    prompt: str,
    model: str,
    *,
    system_message: str,
    require_local: bool = False,
) -> IntegrityAIReport:
    chain = _build_integrity_report_chain(
        model,
        system_message=system_message,
        require_local=require_local,
    )
    parser = PydanticOutputParser(pydantic_object=IntegrityAIReport)
    try:
        report = chain.invoke(
            {
                "prompt": prompt,
                "format_instructions": parser.get_format_instructions(),
            }
        )
    except OutputParserException as error:
        raise OllamaResponseError(
            "Ollama returned a report that did not match the required schema."
        ) from error
    except httpx.HTTPError as error:
        raise OllamaUnavailable(
            "Could not generate the report with Ollama. Check the local Ollama service and model."
        ) from error

    try:
        if isinstance(report, IntegrityAIReport):
            return report
        if isinstance(report, str):
            return IntegrityAIReport.model_validate_json(report)
        return IntegrityAIReport.model_validate(report)
    except ValidationError as error:
        raise OllamaResponseError(
            "Ollama returned a report that did not match the required schema."
        ) from error


def generate_synthetic_integrity_report(
    profile: SyntheticIntegrityProfile,
    model: str,
) -> IntegrityAIReport:
    return _generate_integrity_report(
        format_synthetic_report_prompt(profile),
        model,
        system_message=(
            "You produce concise, evidence-grounded reports from synthetic "
            "exam-monitoring data only. Do not infer intent."
        ),
    )


def generate_session_integrity_report(
    profile: SessionIntegrityProfile,
    model: str,
) -> IntegrityAIReport:
    return _generate_integrity_report(
        format_session_integrity_prompt(profile),
        model,
        system_message=(
            "You produce concise, evidence-grounded reports from minimized "
            "exam-monitoring summaries. Do not infer intent or misconduct."
        ),
        require_local=True,
    )
