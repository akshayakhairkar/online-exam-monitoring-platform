# ExamGuard frontend

The React 19/Vite frontend integrates with the FastAPI contract from the
`milestone-2` backend branch. It does not implement backend-only features such
as candidate profiles, session history, exam questions, or candidate
management.

## Run locally

1. Start the `milestone-2` FastAPI backend with its required `SECRET_KEY`
   configured in the project-root `.env` file. The API defaults to
   `http://127.0.0.1:8000` and allows the Vite origins on port 5173.
2. In this directory, optionally copy `.env.example` to `.env` and set
   `VITE_API_BASE_URL` to the backend origin.
3. Install frontend dependencies and start Vite:

   ```sh
   npm install
   npm run dev
   ```

4. Validate the frontend:

   ```sh
   npm run lint
   npm run build
   ```

## Available screens

- Candidate welcome, registration, and sign-in.
- Candidate session preparation, session status, pause/resume, submission, and
  local face-presence monitoring.
- Admin sign-in and report lookup by a known session ID, with CSV/JSON export.

Candidate and admin authorization is enforced by the backend bearer-token
dependencies; frontend route guards are only a navigation aid. The API has no
logout or refresh endpoint, so signing out removes the browser token.

Registration-photo capture remains the backend's OpenCV workflow: the API opens
a camera window on the machine running FastAPI. It does not provide a browser
photo preview or an image-serving endpoint. During examination, video is
processed locally using MediaPipe; only supported monitoring event types are
sent to the API. MediaPipe's WebAssembly runtime is loaded from jsDelivr.
