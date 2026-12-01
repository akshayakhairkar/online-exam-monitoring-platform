import { useState } from 'react';
import { getSessionReport } from '../api/examGuardApi';
import Alert from '../components/Alert';
import LoadingButton from '../components/LoadingButton';
import PortalLayout from '../components/PortalLayout';
import StatusBadge from '../components/StatusBadge';
import { getApiErrorMessage } from '../utils/apiError';
import formatDateTime from '../utils/formatDateTime';

const EVENT_LABELS = {
    TAB_HIDDEN: 'Exam tab hidden',
    WINDOW_BLUR: 'Exam window lost focus',
    FACE_MISSING: 'Face not detected',
    CAMERA_UNAVAILABLE: 'Camera unavailable',
};

function downloadFile(content, filename, contentType) {
    const url = URL.createObjectURL(new Blob([content], { type: contentType }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

function csvCell(value) {
    return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

export default function AdminDashboard() {
    const [sessionId, setSessionId] = useState('');
    const [report, setReport] = useState(null);
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [loading, setLoading] = useState(false);

    async function loadReport(targetId = sessionId) {
        setError('');
        setNotice('');
        setLoading(true);
        try {
            const { data } = await getSessionReport(targetId);
            setReport(data);
            setSessionId(String(data.session_id));
            if (data.total_events === 0) setNotice('No monitoring events have been recorded for this session.');
        } catch (requestError) {
            setReport(null);
            setError(getApiErrorMessage(requestError, 'Could not load the session report.'));
        } finally {
            setLoading(false);
        }
    }

    function handleSubmit(event) {
        event.preventDefault();
        void loadReport();
    }

    function downloadCsv() {
        if (!report) return;
        const rows = [
            ['Session ID', report.session_id],
            ['Session status', report.session_status],
            ['Started at', formatDateTime(report.start_time)],
            ['Submitted at', formatDateTime(report.end_time)],
            ['Total events', report.total_events],
            ['Integrity indicator', report.integrity_score],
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
        const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
        downloadFile(`\uFEFF${csv}`, `session-${report.session_id}-report.csv`, 'text/csv;charset=utf-8');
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
            title="Session integrity reports"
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
                                <span className="eyebrow">SESSION REPORT</span>
                                <h2>Session #{report.session_id}</h2>
                                <p>Check the session status and recorded monitoring events below.</p>
                            </div>
                            <div className="report-overview__actions">
                                <StatusBadge status={report.session_status} />
                                <button
                                    className="button button--outline button--small"
                                    type="button"
                                    onClick={() => void loadReport(report.session_id)}
                                    disabled={loading}
                                >
                                    Refresh
                                </button>
                            </div>
                        </div>
                        <div className="report-meta-grid">
                            <div><span>Started</span><strong>{formatDateTime(report.start_time)}</strong></div>
                            <div><span>Submitted</span><strong>{formatDateTime(report.end_time)}</strong></div>
                            <div><span>Total events</span><strong>{report.total_events}</strong></div>
                        </div>
                    </section>

                    <section className="report-score-grid">
                        <article className="surface-card score-card">
                            <div className="card-heading">
                                <div><span className="eyebrow">SCORE FROM RECORDED EVENTS</span><h2>Integrity score</h2></div>
                                <span className="score-value">{report.integrity_score}<small>/100</small></span>
                            </div>
                            <div
                                className="score-meter"
                                role="meter"
                                aria-label="Integrity score"
                                aria-valuemin="0"
                                aria-valuemax="100"
                                aria-valuenow={report.integrity_score}
                            >
                                <span style={{ width: `${report.integrity_score}%` }} />
                            </div>
                            <p className="score-note">
                                This score is a review aid, not proof of misconduct or an automatic decision.
                            </p>
                        </article>
                        <article className="surface-card score-card score-card--events">
                            <span className="eyebrow">EVENT SUMMARY</span>
                            <h2>{report.total_events} recorded {report.total_events === 1 ? 'event' : 'events'}</h2>
                            <div className="event-summary">
                                {Object.entries(report.event_counts).map(([eventType, count]) => (
                                    <div className="event-summary__row" key={eventType}>
                                        <span className="event-summary__marker" />
                                        <span>{EVENT_LABELS[eventType] || eventType}</span>
                                        <strong>{count}</strong>
                                        <small>−{report.score_penalties[eventType] ?? 0}</small>
                                    </div>
                                ))}
                            </div>
                        </article>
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