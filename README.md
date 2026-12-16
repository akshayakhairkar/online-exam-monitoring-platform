# online-exam-monitoring-platform
An AI-powered online exam monitoring and integrity analytics platform.

## Candidate API authentication

Set a private `SECRET_KEY` of at least 32 characters in the project-root
`.env` file before starting the backend. Generate one with
`python -c "import secrets; print(secrets.token_urlsafe(32))"` and keep it
out of source control.

Candidate login returns a bearer token. Exam-session operations and candidate
photo capture require that token, and candidates can only manage their own
sessions. In Swagger, use **Authorize** and enter the token returned by login.

Admins can review the latest 100 monitoring events for a session from the
`/admin` page after signing in. The event-review API requires an admin token.

The candidate event API allows an event type to be recorded once per session
every 5 seconds. A repeated event within that cooldown receives HTTP 429 and a
`Retry-After` header. Admin report timestamps are displayed in Indian Standard
Time (IST); stored event timestamps remain UTC.

## Webcam face-presence monitoring

During an `IN_PROGRESS` exam, the candidate dashboard requests camera access
and checks for a face in the browser. A `FACE_MISSING` event is recorded after
8 seconds without a detected face; `CAMERA_UNAVAILABLE` is recorded if camera
access fails or the camera disconnects. Monitoring stops when the exam is
paused or submitted.

Video frames are processed locally and are not uploaded. The browser sends
face-detection sample counts in batches to `/sessions/{session_id}/face-metrics`;
the backend stores them in SQLite and exposes the calculated face-presence ratio
in the admin session report. This ratio is based on successful detector checks,
not continuous video time, and browser-reported metrics are not tamper-proof.
Only monitoring event types and sample counts are sent to the backend. The
face-detection model is served from the frontend, while MediaPipe's WebAssembly
runtime is loaded from jsDelivr, so initialization requires an internet
connection. Camera access requires localhost or HTTPS and candidate permission.

## Module 3.1: Integrity analysis and session reports

Admins can load `/sessions/{session_id}/report` from the admin dashboard to
review the session status, event counts, integrity indicator, and complete
event timeline. Reports can be downloaded as CSV or JSON. The endpoint requires
an admin token.

The Pandas scoring service starts at 100 and subtracts 10 per `TAB_HIDDEN`, 5
per `WINDOW_BLUR`, and 15 per `FACE_MISSING` event, with a floor of 0.
`CAMERA_UNAVAILABLE` is counted and displayed but does not lower the indicator
because it may represent a technical problem. When face samples are available,
the score also subtracts up to 20 points based on the face-presence ratio; no
face samples means no face-presence penalty. Scores from 81-100 are labelled
Low risk, 61-80 Medium risk, and 0-60 High risk. A score of 60 or lower
automatically marks an active or paused session `DISQUALIFIED` and ends it.
These weights and thresholds are defined in
`app/services/integrity_analysis.py`. The score is a rule-based indicator, not
proof of misconduct.

## Module 3.2: Platform analytics

Admins can load `/admin/analytics` from the admin dashboard. It summarizes
started sessions with an integrity-score distribution chart, an event-frequency
heatmap showing average event counts by risk label, risk-cohort summaries, and
K-Means session clusters. Clustering uses standardized event counts, face
presence ratio, and integrity score, with a fixed random seed for repeatable
results. Sessions without face samples use the median available face ratio for
clustering (or 0.5 when the dataset has no ratios); their integrity score still
receives no face-presence penalty. Cohorts are grouped by Low, Medium, and High
risk labels, not by candidate demographics. Chart images are generated on
request and returned to the admin dashboard; no chart files are stored.

## Ollama synthetic report demo

Admins can choose a generated Low, Medium, or High profile in the dashboard to
request a report from Ollama. The backend uses Ollama's local HTTP API at
`http://127.0.0.1:11434` by default; set `OLLAMA_BASE_URL` to use another
Ollama host and optionally set `OLLAMA_MODEL` to select a specific installed
model. Without `OLLAMA_MODEL`, the backend selects an installed local model and
does not automatically use `:cloud` models. If no local model is installed,
the report endpoint returns an actionable configuration error. For example,
install a small local model with `ollama pull llama3.2:3b`.

Only generated synthetic metrics are sent to the selected model; real candidate
session logs and scores are never included. If an Ollama cloud model is
explicitly selected, its report request is processed by Ollama Cloud. No
external AI API key is used by this feature.

## Module 3.3: High-risk alerts and screenshot evidence

When a session reaches High risk (integrity score 60 or lower), the backend
disqualifies the active exam and creates one alert for that session. The
candidate browser then captures one JPEG webcam frame and uploads it using the
candidate's session token. If capture or upload fails, the candidate sees an
error and the alert is still recorded without evidence. Admins can review and
update alert status in the dashboard and view available evidence through the
authenticated API.

Evidence is encrypted before it is stored in SQLite and is deleted after two
days. Expired evidence is cleaned up at startup, hourly, and when alert/evidence
lists are accessed. Configure `EVIDENCE_ENCRYPTION_KEY` in the ignored
project-root `.env` file with a Fernet key; generate one locally with
`python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`.
Keep the key backed up and private: evidence encrypted with a lost key cannot
be recovered. Screenshots are captured only for high-risk/disqualified
sessions, not continuously, and are never sent to an AI model.

## AI fundamentals demo exam

The candidate exam page includes a five-question multiple-choice demo about AI.
Candidates can select one option per question and submit the exam to see their
score and explanations. The demo questions and quiz score are held in the
frontend; exam answers are not stored by the backend.
