import { useState } from 'react';
import { getSessionAIReport, getSyntheticAIReport } from '../../api/examGuardApi';
import Alert from '../../components/Alert';
import LoadingButton from '../../components/LoadingButton';
import PortalLayout from '../../components/PortalLayout';
import { getApiErrorMessage } from '../../utils/apiError';
import { downloadFile, toCsv } from '../../utils/exportFiles';

const SCENARIOS = ['Low', 'Medium', 'High'];
const EVENT_LABELS = {
    TAB_HIDDEN: 'Exam tab hidden',
    WINDOW_BLUR: 'Exam window lost focus',
    FACE_MISSING: 'Face missing',
    CAMERA_UNAVAILABLE: 'Camera unavailable',
};

function formatFacePresence(value) {
    return typeof value === 'number' && Number.isFinite(value)
        ? `${(value * 100).toFixed(1)}%`
        : 'Not available';
}

export default function AdminAIDemo() {
    const [scenario, setScenario] = useState('Low');
    const [sessionId, setSessionId] = useState('');
    const [result, setResult] = useState(null);
    const [resultSource, setResultSource] = useState('');
    const [error, setError] = useState('');
    const [loadingSource, setLoadingSource] = useState('');

    async function generate(source, request) {
        setError('');
        setResult(null);
        setResultSource('');
        setLoadingSource(source);
        try {
            const { data } = await request();
            setResult(data);
            setResultSource(source);
        } catch (requestError) {
            setError(
                getApiErrorMessage(
                    requestError,
                    'Could not generate the AI report.',
                ),
            );
        } finally {
            setLoadingSource('');
        }
    }

    function generateSessionReport(event) {
        event.preventDefault();
        void generate('session', () => getSessionAIReport(sessionId));
    }

    function generateSyntheticReport(event) {
        event.preventDefault();
        void generate('synthetic', () => getSyntheticAIReport(scenario));
    }

    function downloadReportJson() {
        if (!result) return;
        const reportId = isSessionReport ? `session-${result.session_id}` : `synthetic-${result.profile.scenario.toLowerCase()}`;
        downloadFile(
            JSON.stringify(result, null, 2),
            `examguard-ai-report-${reportId}.json`,
            'application/json',
        );
    }

    function downloadReportCsv() {
        if (!result) return;
        const rows = [
            ['Report type', isSessionReport ? 'Session' : 'Synthetic'],
            ['Session ID', isSessionReport ? result.session_id : ''],
            ['Risk label', result.profile.risk_label],
            ['Integrity score', result.profile.integrity_score],
            ['Face presence ratio', result.profile.face_presence_ratio ?? 'Not recorded'],
            ['AI model', result.generation_model],
            ['Summary', result.report.summary],
            ['Recommended review', result.report.recommended_review],
            [],
            ['Observation'],
            ...result.report.observations.map((observation) => [observation]),
            [],
            ['Limitation'],
            ...result.report.limitations.map((limitation) => [limitation]),
        ];
        const reportId = isSessionReport ? `session-${result.session_id}` : `synthetic-${result.profile.scenario.toLowerCase()}`;
        downloadFile(toCsv(rows), `examguard-ai-report-${reportId}.csv`, 'text/csv;charset=utf-8');
    }

    const isSessionReport = resultSource === 'session';

    return (
        <PortalLayout
            area="admin"
            title="AI Integrity Reports"
            description="Generate an advisory report from a real session or a synthetic sample."
        >
            <section className="surface-card report-search-card">
                <div className="report-search-card__intro">
                    <span className="search-icon" aria-hidden="true">✦</span>
                    <div>
                        <span className="eyebrow">SESSION REVIEW</span>
                        <h2>Generate a report for a session</h2>
                        <p>
                            Enter a session ID to summarize its recorded monitoring data.
                            Only event counts and derived monitoring metrics are sent to a
                            local Ollama model; candidate identity, session ID, images, and
                            event timestamps are excluded.
                        </p>
                    </div>
                </div>
                <form className="report-search-form" onSubmit={generateSessionReport}>
                    <label className="form-field">
                        <span>Session ID</span>
                        <input
                            type="number"
                            min="1"
                            step="1"
                            inputMode="numeric"
                            placeholder="e.g. 1042"
                            value={sessionId}
                            onChange={(event) => setSessionId(event.target.value)}
                            required
                        />
                    </label>
                    <LoadingButton
                        className="button button--primary"
                        type="submit"
                        loading={loadingSource === 'session'}
                        disabled={Boolean(loadingSource && loadingSource !== 'session')}
                    >
                        Generate session report <span aria-hidden="true">→</span>
                    </LoadingButton>
                </form>
            </section>

            <section className="surface-card report-search-card ai-synthetic-card">
                <div className="report-search-card__intro">
                    <span className="search-icon" aria-hidden="true">✧</span>
                    <div>
                        <span className="eyebrow">SYNTHETIC SCENARIOS</span>
                        <h2>Try a sample profile</h2>
                        <p>
                            This preview uses generated data only and does not look up or
                            send any candidate session information.
                        </p>
                    </div>
                </div>
                <form className="report-search-form" onSubmit={generateSyntheticReport}>
                    <label className="form-field">
                        <span>Risk scenario</span>
                        <select
                            value={scenario}
                            onChange={(event) => setScenario(event.target.value)}
                        >
                            {SCENARIOS.map((risk) => (
                                <option key={risk} value={risk}>{risk}</option>
                            ))}
                        </select>
                    </label>
                    <LoadingButton
                        className="button button--outline"
                        type="submit"
                        loading={loadingSource === 'synthetic'}
                        disabled={Boolean(loadingSource && loadingSource !== 'synthetic')}
                    >
                        Generate sample <span aria-hidden="true">→</span>
                    </LoadingButton>
                </form>
            </section>

            {error && <Alert>{error}</Alert>}

            {result && (
                <section className="report-results" aria-live="polite">
                    <div className="download-actions">
                        <button className="button button--outline button--small" type="button" onClick={downloadReportCsv}>
                            Download AI report CSV
                        </button>
                        <button className="button button--outline button--small" type="button" onClick={downloadReportJson}>
                            Download AI report JSON
                        </button>
                    </div>
                    <article className="surface-card report-integrity-section">
                        <span className="eyebrow">
                            {isSessionReport ? `SESSION #${result.session_id} · ` : 'SYNTHETIC PROFILE · '}
                            Generated by {result.generation_model}
                        </span>
                        {result.generation_model.includes(':cloud') && (
                            <Alert tone="info" role="note">
                                This synthetic profile is being sent to Ollama Cloud.
                                Real session reports only allow a local Ollama model.
                            </Alert>
                        )}
                        <h2>{result.report.summary}</h2>
                        <p>
                            {isSessionReport && `Status: ${result.profile.session_status}. `}
                            Profile: {result.profile.risk_label} risk,
                            {' '}{result.profile.integrity_score}/100 integrity score,
                            {' '}{formatFacePresence(result.profile.face_presence_ratio)}
                            {' '}face presence.
                        </p>
                    </article>

                    {isSessionReport && (
                        <article className="surface-card ai-session-evidence">
                            <h3>Session evidence supplied to the report</h3>
                            <p>
                                {result.profile.total_events} recorded monitoring events.
                                {' '}Face presence: {result.profile.face_present_samples}/
                                {result.profile.face_sample_count} samples.
                            </p>
                            <ul>
                                {Object.entries(result.profile.event_counts).map(([eventType, count]) => (
                                    <li key={eventType}>
                                        <span>{EVENT_LABELS[eventType] || eventType}</span>
                                        <strong>{count}</strong>
                                    </li>
                                ))}
                            </ul>
                        </article>
                    )}

                    <div className="report-score-grid">
                        <article className="surface-card">
                            <h3>Observations</h3>
                            <ul>
                                {result.report.observations.map((observation, index) => (
                                    <li key={`${index}-${observation}`}>{observation}</li>
                                ))}
                            </ul>
                        </article>
                        <article className="surface-card">
                            <h3>Limitations</h3>
                            <ul>
                                {result.report.limitations.map((limitation, index) => (
                                    <li key={`${index}-${limitation}`}>{limitation}</li>
                                ))}
                            </ul>
                        </article>
                    </div>
                    <article className="surface-card">
                        <h3>Suggested human review</h3>
                        <p>{result.report.recommended_review}</p>
                    </article>
                    <p className="analytics-disclaimer">
                        This generated report is advisory, may be imperfect, and is not proof of misconduct.
                        A human reviewer must verify the underlying evidence and context.
                    </p>
                </section>
            )}
        </PortalLayout>
    );
}
