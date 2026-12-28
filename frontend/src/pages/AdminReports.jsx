import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getSessionReport } from '../api/examGuardApi';
import Alert from '../components/Alert';
import LoadingButton from '../components/LoadingButton';
import PortalLayout from '../components/PortalLayout';
import StatusBadge from '../components/StatusBadge';
import { getApiErrorMessage } from '../utils/apiError';
import { downloadFile, toCsv } from '../utils/exportFiles';
import formatDateTime from '../utils/formatDateTime';

const EVENT_LABELS = {
    TAB_HIDDEN: 'Exam tab hidden',
    WINDOW_BLUR: 'Exam window lost focus',
    FACE_MISSING: 'Face missing',
    CAMERA_UNAVAILABLE: 'Camera unavailable',
};

const EVENT_EXPLANATIONS = {
    FACE_MISSING: 'No face was detected in the camera view for at least eight seconds.',
    CAMERA_UNAVAILABLE: 'The camera could not be accessed or disconnected during the session.',
    TAB_HIDDEN: 'The browser reported that the exam tab became hidden, such as after switching tabs.',
    WINDOW_BLUR: 'The exam window lost focus, such as when another window was selected.',
};

export default function AdminReports() {
    const [searchParams] = useSearchParams();
    const requestedSessionId = searchParams.get('session_id') || '';
    const shouldLoadRequestedSession = /^[1-9]\d*$/.test(requestedSessionId);
    const [sessionId, setSessionId] = useState(() => requestedSessionId);
    const [report, setReport] = useState(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [loading, setLoading] = useState(shouldLoadRequestedSession);

    const showReport = useCallback((data) => {
        setReport(data);
        setSessionId(String(data.session_id));
        if (data.total_events === 0) setNotice('No monitoring events have been recorded for this session.');
    }, []);

    const showReportError = useCallback((requestError) => {
        setReport(null);
        setError(getApiErrorMessage(requestError, 'Could not load the session report.'));
    }, []);

    useEffect(() => {
        if (!shouldLoadRequestedSession) return undefined;
        let active = true;

        getSessionReport(requestedSessionId)
            .then(({ data }) => {
                if (active) showReport(data);
            })
            .catch((requestError) => {
                if (active) showReportError(requestError);
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
        };
    }, [requestedSessionId, shouldLoadRequestedSession, showReport, showReportError]);

    async function loadReport(targetId) {
        setError('');
        setNotice('');
        setLoading(true);
        try {
            const { data } = await getSessionReport(targetId);
            showReport(data);
        } catch (requestError) {
            showReportError(requestError);
        } finally {
            setLoading(false);
        }
    }

    function handleSubmit(event) {
        event.preventDefault();
        void loadReport(sessionId);
    }

    function downloadCsv() {
        if (!report) return;
        const rows = [
            ['Session ID', report.session_id],
            ['Session status', report.session_status],
            ['Started at', formatDateTime(report.start_time)],
            ['Ended at', formatDateTime(report.end_time)],
            ['Total events', report.total_events],
            ['Integrity indicator', report.integrity_score],
            ['Risk label', report.risk_label],
            ['Face presence ratio', report.face_presence_ratio ?? 'Not recorded'],
            ['Face-present samples', report.face_present_samples],
            ['Total face samples', report.total_samples],
            ['Face-presence score penalty', report.face_presence_penalty],
            [],
            ['Event type', 'Count', 'Score penalty'],
            ...Object.entries(report.event_counts).map(([eventType, count]) => [
                eventType,
                count,
                report.score_penalties[eventType] ?? 0,
            ]),
            [],
            ['Event', 'Event type', 'Recorded at'],
            ...report.events.map((event) => [
                EVENT_LABELS[event.event_type] || event.event_type,
                event.event_type,
                formatDateTime(event.occurred_at),
            ]),
        ];
        downloadFile(toCsv(rows), `session-${report.session_id}-report.csv`, 'text/csv;charset=utf-8');
    }

    function downloadJson() {
        if (!report) return;
        downloadFile(
            JSON.stringify(report, null, 2),
            `session-${report.session_id}-report.json`,
            'application/json',
        );
    }

    return (
        <PortalLayout
            area="admin"
            title="Session Reports"
            description="Look up a session by ID to view its status, event counts, and event timeline."
        >
            <section className="surface-card report-search-card">
                <div className="report-search-card__intro">
                    <span className="search-icon" aria-hidden="true">⌕</span>
                    <div>
                        <span className="eyebrow">SESSION LOOKUP</span>
                        <h2>Enter a session ID</h2>
                        <p>The API does not provide a session list or candidate directory.</p>
                    </div>
                </div>
                <form className="report-search-form" onSubmit={handleSubmit}>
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
                    <LoadingButton className="button button--primary" type="submit" loading={loading}>
                        Load report <span aria-hidden="true">→</span>
                    </LoadingButton>
                </form>
            </section>

            {error && <Alert>{error}</Alert>}
            {notice && <Alert tone="info" role="status">{notice}</Alert>}

            {!report && !loading && !error && (
                <section className="report-empty-state">
                    <div className="report-empty-state__icon" aria-hidden="true">▤</div>
                    <h2>View a session report</h2>
                    <p>
                        Enter a session ID to see its status, integrity score, event counts, and timeline.
                    </p>
                </section>
            )}

            {loading && (
                <section className="surface-card report-loading">
                    <span className="spinner spinner--dark" /> Loading report…
                </section>
            )}

            {report && !loading && (
                <div className="report-results">
                    <section className="surface-card report-overview">
                        <div className="report-overview__heading">
                            <div>
                                <span className="eyebrow">SESSION OVERVIEW</span>
                                <h2>Session #{report.session_id}</h2>
                                <p>Session details returned by the API.</p>
                            </div>
                            <div className="report-overview__actions">
                                <StatusBadge status={report.session_status} />
                                <button
                                    className="button button--outline button--small"
                                    type="button"
                                    onClick={() => void loadReport(String(report.session_id))}
                                    disabled={loading}
                                >
                                    Refresh
                                </button>
                            </div>
                        </div>
                        <div className="report-meta-grid">
                            <div>
                                <span>Candidate ID</span>
                                <strong>
                                    {report.candidate_id !== null && report.candidate_id !== undefined
                                        ? report.candidate_id
                                        : 'Not available'}
                                </strong>
                            </div>
                            <div><span>Started</span><strong>{formatDateTime(report.start_time)}</strong></div>
                            <div>
                                <span>{report.session_status === 'SUBMITTED' ? 'Submission time' : 'Ended at'}</span>
                                <strong>{formatDateTime(report.end_time)}</strong>
                            </div>
                        </div>
                    </section>

                    <section className="report-integrity-section" aria-labelledby="report-integrity-heading">
                        <div className="report-section-heading">
                            <div>
                                <span className="eyebrow">INTEGRITY OVERVIEW</span>
                                <h2 id="report-integrity-heading">Integrity indicator and event count</h2>
                            </div>
                        </div>
                        <div className="report-score-grid">
                            <article className="surface-card score-card">
                                <div className="card-heading">
                                    <div><span className="eyebrow">SCORE FROM RECORDED EVENTS</span><h2>Integrity indicator</h2></div>
                                    <span className="score-value">{report.integrity_score}<small>/100</small></span>
                                </div>
                                <div
                                    className="score-meter"
                                    role="meter"
                                    aria-label="Integrity indicator"
                                    aria-valuemin="0"
                                    aria-valuemax="100"
                                    aria-valuenow={report.integrity_score}
                                >
                                    <span style={{ width: `${report.integrity_score}%` }} />
                                </div>
                                <p className="score-note">
                                    This indicator supports human review and is not proof of misconduct.
                                    A score of 60 or lower automatically ends the session.
                                </p>
                            </article>
                            <article className="surface-card score-card score-card--events">
                                <span className="eyebrow">TOTAL EVENTS</span>
                                <strong className="report-total-event-count">{report.total_events}</strong>
                                <p className="report-total-event-note">
                                    {report.total_events === 1 ? 'monitoring event recorded' : 'monitoring events recorded'}
                                    {' '}for this session.
                                </p>
                            </article>
                        </div>
                    </section>

                    <section className="surface-card report-event-breakdown" aria-labelledby="event-breakdown-heading">
                        <div className="report-section-heading">
                            <div>
                                <span className="eyebrow">RECORDED BY TYPE</span>
                                <h2 id="event-breakdown-heading">Event breakdown</h2>
                            </div>
                        </div>
                        {Object.entries(report.event_counts).length ? (
                            <div className="report-event-breakdown__list">
                                {Object.entries(report.event_counts).map(([eventType, count]) => (
                                    <div className="report-event-breakdown__row" key={eventType}>
                                        <div className="report-event-breakdown__type">
                                            <strong>{EVENT_LABELS[eventType] || eventType}</strong>
                                            <code>{eventType}</code>
                                        </div>
                                        <div className="report-event-breakdown__count">
                                            <strong>{count}</strong>
                                            <span>{count === 1 ? 'event' : 'events'}</span>
                                        </div>
                                        <div className="report-event-breakdown__penalty">
                                            <span>Score penalty</span>
                                            <strong>{report.score_penalties[eventType] ?? 0}</strong>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <div className="no-events">No monitoring events have been recorded for this session.</div>
                        )}
                    </section>

                    <section className="surface-card report-review-card" aria-labelledby="report-review-heading">
                        <div className="report-section-heading">
                            <div>
                                <span className="eyebrow">REVIEW INFORMATION</span>
                                <h2 id="report-review-heading">What each event means</h2>
                            </div>
                        </div>
                        <dl className="report-event-definitions">
                            {Object.entries(EVENT_EXPLANATIONS).map(([eventType, explanation]) => (
                                <div key={eventType}>
                                    <dt>{EVENT_LABELS[eventType]}</dt>
                                    <dd>{explanation}</dd>
                                </div>
                            ))}
                        </dl>
                        <p className="report-review-note">
                            Event records and the integrity indicator support human review. They are not proof of misconduct.
                        </p>
                    </section>

                    <section className="surface-card event-timeline-card">
                        <div className="card-heading event-timeline-card__heading">
                            <div><span className="eyebrow">RECORDED EVENTS</span><h2>Event timeline</h2></div>
                            <div className="download-actions">
                                <button className="button button--outline button--small" type="button" onClick={downloadCsv}>
                                    Download CSV
                                </button>
                                <button className="button button--outline button--small" type="button" onClick={downloadJson}>
                                    Download JSON
                                </button>
                            </div>
                        </div>
                        {report.events.length ? (
                            <div className="table-scroll">
                                <table className="report-table">
                                    <thead><tr><th>Event</th><th>Type</th><th>Recorded at</th></tr></thead>
                                    <tbody>
                                        {report.events.map((event) => (
                                            <tr key={event.id}>
                                                <td><span className="timeline-dot" />{EVENT_LABELS[event.event_type] || event.event_type}</td>
                                                <td><code>{event.event_type}</code></td>
                                                <td>{formatDateTime(event.occurred_at)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        ) : (
                            <div className="no-events">No monitoring events have been recorded for this session.</div>
                        )}
                    </section>
                </div>
            )}
        </PortalLayout>
    );
}
