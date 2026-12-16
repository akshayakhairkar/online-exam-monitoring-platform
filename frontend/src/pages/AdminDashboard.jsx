import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import API from '../api/axios';
import formatDateTime from '../utils/formatDateTime';

const EVENT_LABELS = {
    TAB_HIDDEN: 'Exam tab hidden',
    WINDOW_BLUR: 'Exam window lost focus',
    FACE_MISSING: 'No face detected for 8+ seconds',
    CAMERA_UNAVAILABLE: 'Camera unavailable',
};

const downloadFile = (content, filename, contentType) => {
    const url = URL.createObjectURL(new Blob([content], { type: contentType }));
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
};

const csvCell = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

export default function AdminDashboard() {
    const [sessionId, setSessionId] = useState('');
    const [report, setReport] = useState(null);
    const [message, setMessage] = useState('');
    const [loading, setLoading] = useState(false);
    const [analytics, setAnalytics] = useState(null);
    const [analyticsMessage, setAnalyticsMessage] = useState('');
    const [analyticsLoading, setAnalyticsLoading] = useState(false);
    const [aiScenario, setAiScenario] = useState('Low');
    const [aiDemo, setAiDemo] = useState(null);
    const [aiDemoMessage, setAiDemoMessage] = useState('');
    const [aiDemoLoading, setAiDemoLoading] = useState(false);
    const [alerts, setAlerts] = useState([]);
    const [alertsMessage, setAlertsMessage] = useState('');
    const [alertsLoading, setAlertsLoading] = useState(true);
    const [evidenceUrl, setEvidenceUrl] = useState('');
    const [activeSection, setActiveSection] = useState('reports');
    const navigate = useNavigate();
    const sections = [
        { id: 'reports', label: 'Session reports' },
        { id: 'analytics', label: 'Analytics' },
        { id: 'alerts', label: 'High-risk alerts' },
        { id: 'ai-demo', label: 'Synthetic report demo' },
    ];

    useEffect(() => {
        if (!localStorage.getItem('token') || localStorage.getItem('role') !== 'admin') {
            navigate('/admin-login', { replace: true });
        }
    }, [navigate]);

    const loadAlerts = useCallback(async () => {
        setAlertsMessage('');
        setAlertsLoading(true);
        try {
            const response = await API.get('/admin/alerts');
            setAlerts(response.data);
        } catch (error) {
            setAlertsMessage(
                error.response?.data?.detail || 'Could not load integrity alerts.'
            );
        } finally {
            setAlertsLoading(false);
        }
    }, []);

    useEffect(() => {
        let active = true;
        API.get('/admin/alerts')
            .then((response) => {
                if (active) setAlerts(response.data);
            })
            .catch((error) => {
                if (active) {
                    setAlertsMessage(
                        error.response?.data?.detail || 'Could not load integrity alerts.'
                    );
                }
            })
            .finally(() => {
                if (active) setAlertsLoading(false);
            });
        return () => {
            active = false;
        };
    }, []);

    useEffect(() => () => {
        if (evidenceUrl) URL.revokeObjectURL(evidenceUrl);
    }, [evidenceUrl]);

    const updateAlertStatus = async (alertId, status) => {
        setAlertsMessage('');
        try {
            const response = await API.patch(`/admin/alerts/${alertId}`, { status });
            setAlerts((current) => current.map((alert) => (
                alert.id === alertId ? response.data : alert
            )));
        } catch (error) {
            setAlertsMessage(
                error.response?.data?.detail || 'Could not update the alert status.'
            );
        }
    };

    const showEvidence = async (alertId) => {
        setAlertsMessage('');
        try {
            const response = await API.get(
                `/admin/alerts/${alertId}/evidence`,
                { responseType: 'blob' }
            );
            setEvidenceUrl((current) => {
                if (current) URL.revokeObjectURL(current);
                return URL.createObjectURL(response.data);
            });
        } catch (error) {
            setAlertsMessage(
                error.response?.data?.detail || 'Could not load screenshot evidence.'
            );
        }
    };

    const fetchReport = async (targetSessionId) => {
        setMessage('');
        setLoading(true);

        try {
            const response = await API.get(`/sessions/${targetSessionId}/report`);
            setReport(response.data);
            if (response.data.total_events === 0) {
                setMessage('No events have been recorded for this session.');
            }
        } catch (error) {
            setMessage(error.response?.data?.detail || 'Could not load the session report.');
        } finally {
            setLoading(false);
        }
    };

    const loadReport = (event) => {
        event.preventDefault();
        setReport(null);
        void fetchReport(sessionId);
    };

    const refreshReport = () => {
        if (report) {
            void fetchReport(report.session_id);
        }
    };

    const loadAnalytics = async () => {
        setAnalyticsMessage('');
        setAnalyticsLoading(true);
        try {
            const response = await API.get('/admin/analytics');
            setAnalytics(response.data);
        } catch (error) {
            setAnalyticsMessage(
                error.response?.data?.detail || 'Could not load platform analytics.'
            );
        } finally {
            setAnalyticsLoading(false);
        }
    };

    const generateAiDemo = async () => {
        setAiDemoMessage('');
        setAiDemoLoading(true);
        try {
            const response = await API.get(
                `/admin/ai-demo/${encodeURIComponent(aiScenario)}`
            );
            setAiDemo(response.data);
        } catch (error) {
            setAiDemoMessage(
                error.response?.data?.detail || 'Could not generate the synthetic AI report.'
            );
        } finally {
            setAiDemoLoading(false);
        }
    };

    const downloadCsv = () => {
        const rows = [
            ['Session ID', report.session_id],
            ['Session status', report.session_status],
            ['Started at (IST)', formatDateTime(report.start_time) || ''],
            ['Ended at (IST)', formatDateTime(report.end_time) || ''],
            ['Total events', report.total_events],
            ['Integrity indicator', report.integrity_score],
            ['Risk label', report.risk_label],
            ['Face presence ratio', report.face_presence_ratio ?? 'Not available'],
            ['Face presence penalty', report.face_presence_penalty],
            [],
            ['Event type', 'Count', 'Score penalty'],
            ...Object.entries(report.event_counts).map(([eventType, count]) => [
                eventType,
                count,
                report.score_penalties[eventType] ?? 0,
            ]),
            [],
            ['Event', 'Event type', 'Recorded at (IST)'],
            ...report.events.map((item) => [
                EVENT_LABELS[item.event_type] || item.event_type,
                item.event_type,
                formatDateTime(item.occurred_at),
            ]),
        ];
        const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
        downloadFile(
            `\uFEFF${csv}`,
            `session-${report.session_id}-report.csv`,
            'text/csv;charset=utf-8'
        );
    };

    const downloadJson = () => {
        downloadFile(
            JSON.stringify(report, null, 2),
            `session-${report.session_id}-report.json`,
            'application/json'
        );
    };

    const logout = () => {
        localStorage.removeItem('token');
        localStorage.removeItem('role');
        navigate('/admin-login', { replace: true });
    };

    return (
        <main className="admin-page" style={styles.container}>
            <header className="admin-header" style={styles.header}>
                <h1>Session Integrity Reports</h1>
                <div className="admin-header-actions" style={styles.headerActions}>
                    <button type="button" onClick={logout} style={styles.button}>
                        Logout
                    </button>
                </div>
            </header>

            <nav className="admin-tabs" role="tablist" aria-label="Admin dashboard sections">
                {sections.map((section) => (
                    <button
                        key={section.id}
                        type="button"
                        role="tab"
                        aria-selected={activeSection === section.id}
                        className={activeSection === section.id ? 'admin-tab active' : 'admin-tab'}
                        onClick={() => {
                            setActiveSection(section.id);
                            if (section.id === 'analytics' && !analytics) {
                                void loadAnalytics();
                            }
                        }}
                    >
                        {section.label}
                    </button>
                ))}
            </nav>

            {activeSection === 'analytics' && <section
                className="dashboard-panel"
                role="tabpanel"
                aria-label="Platform analytics"
                style={styles.analyticsSection}
            >
                <h2>Platform analytics</h2>
                {analyticsLoading && <p role="status">Loading platform analytics...</p>}
                {analyticsMessage && <p role="alert">{analyticsMessage}</p>}
                {analytics && (
                    <>
                        <p>Analyzed sessions: {analytics.session_count}</p>
                        <div style={styles.analyticsCharts}>
                            <img
                                alt="Integrity score distribution chart"
                                src={`data:image/png;base64,${analytics.charts.integrity_score_distribution}`}
                                style={styles.analyticsChart}
                            />
                            <img
                                alt="Average event frequency heatmap by risk level"
                                src={`data:image/png;base64,${analytics.charts.event_frequency_heatmap}`}
                                style={styles.analyticsChart}
                            />
                        </div>

                        <h3>Risk cohort profiles</h3>
                        {analytics.risk_cohorts.length > 0 ? (
                            <ul>
                                {analytics.risk_cohorts.map((cohort) => (
                                    <li key={cohort.risk_label}>
                                        {cohort.risk_label}: {cohort.session_count} sessions,
                                        average score {cohort.average_integrity_score},
                                        average face presence {cohort.average_face_presence_ratio === null
                                            ? 'unavailable'
                                            : `${Math.round(cohort.average_face_presence_ratio * 100)}%`}
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p>No started exam sessions are available for analysis.</p>
                        )}

                        <h3>K-Means session clusters</h3>
                        {analytics.clusters.profiles.length > 0 ? (
                            <ul>
                                {analytics.clusters.profiles.map((cluster) => (
                                    <li key={cluster.cluster_id}>
                                        Cluster {cluster.cluster_id}: {cluster.session_count} sessions,
                                        average score {cluster.average_integrity_score},
                                        risk counts {JSON.stringify(cluster.risk_counts)}
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p>No sessions are available to cluster.</p>
                        )}
                    </>
                )}
            </section>}

            {activeSection === 'ai-demo' && <section
                className="dashboard-panel"
                role="tabpanel"
                aria-label="Synthetic AI report demo"
                style={styles.analyticsSection}
            >
                <h2>Ollama synthetic report</h2>
                <p>
                    Reports use generated profiles only. Real candidate session
                    data is never sent to the model.
                </p>
                <div style={styles.form}>
                    <label htmlFor="ai-risk-scenario">Synthetic risk scenario</label>
                    <select
                        id="ai-risk-scenario"
                        value={aiScenario}
                        onChange={(event) => setAiScenario(event.target.value)}
                        style={styles.input}
                    >
                        <option value="Low">Low</option>
                        <option value="Medium">Medium</option>
                        <option value="High">High</option>
                    </select>
                    <button
                        type="button"
                        onClick={generateAiDemo}
                        disabled={aiDemoLoading}
                        style={styles.button}
                    >
                        {aiDemoLoading ? 'Generating...' : 'Generate synthetic report'}
                    </button>
                </div>
                {aiDemoMessage && <p role="alert">{aiDemoMessage}</p>}
                {aiDemo && (
                    <div>
                        <p className="report-source">
                            Generated by Ollama using {aiDemo.generation_model}
                        </p>
                        {aiDemo.generation_model.includes(':cloud') && (
                            <p role="note">
                                This is an Ollama cloud model. The generated synthetic
                                profile is sent to Ollama Cloud; use a local Ollama model
                                to keep inference on this computer.
                            </p>
                        )}
                        <p>
                            Profile: {aiDemo.profile.risk_label} risk,
                            score {aiDemo.profile.integrity_score}/100,
                            face presence {Math.round(aiDemo.profile.face_presence_ratio * 100)}%
                        </p>
                        <h3>{aiDemo.report.summary}</h3>
                        <h4>Observations</h4>
                        <ul>
                            {aiDemo.report.observations.map((observation, index) => (
                                <li key={`${index}-${observation}`}>{observation}</li>
                            ))}
                        </ul>
                        <h4>Limitations</h4>
                        <ul>
                            {aiDemo.report.limitations.map((limitation, index) => (
                                <li key={`${index}-${limitation}`}>{limitation}</li>
                            ))}
                        </ul>
                        <p><strong>Suggested human review:</strong> {aiDemo.report.recommended_review}</p>
                    </div>
                )}
            </section>}

            {activeSection === 'alerts' && <section
                className="dashboard-panel"
                role="tabpanel"
                aria-label="Integrity alerts"
                style={styles.analyticsSection}
            >
                <div style={styles.alertHeader}>
                    <h2>High-risk alerts</h2>
                    <button
                        type="button"
                        onClick={() => void loadAlerts()}
                        disabled={alertsLoading}
                        style={styles.button}
                    >
                        {alertsLoading ? 'Loading alerts...' : 'Refresh alerts'}
                    </button>
                </div>
                {alertsMessage && <p role="alert">{alertsMessage}</p>}
                {alerts.length > 0 ? (
                    <div style={styles.alertList}>
                        {alerts.map((alert) => (
                            <article className="alert-card" key={alert.id} style={styles.alertCard}>
                                <div>
                                    <strong>Alert {alert.id} · Session {alert.session_id}</strong>
                                    <p>
                                        Score {alert.integrity_score}/100 · {alert.risk_label} risk
                                        · Trigger: {EVENT_LABELS[alert.trigger_event_type] || alert.trigger_event_type}
                                    </p>
                                    <p>Created: {formatDateTime(alert.created_at)}</p>
                                    <label>
                                        Status{' '}
                                        <select
                                            value={alert.status}
                                            onChange={(event) => void updateAlertStatus(
                                                alert.id,
                                                event.target.value
                                            )}
                                        >
                                            <option value="OPEN">Open</option>
                                            <option value="REVIEWED">Reviewed</option>
                                            <option value="RESOLVED">Resolved</option>
                                        </select>
                                    </label>
                                </div>
                                <div>
                                    {alert.evidence_available ? (
                                        <>
                                            <button
                                                type="button"
                                                onClick={() => void showEvidence(alert.id)}
                                                style={styles.button}
                                            >
                                                View screenshot evidence
                                            </button>
                                            <p>
                                                Expires: {formatDateTime(alert.evidence_expires_at)}
                                            </p>
                                        </>
                                    ) : (
                                        <p>Screenshot evidence unavailable or expired.</p>
                                    )}
                                </div>
                            </article>
                        ))}
                    </div>
                ) : (
                    !alertsLoading && <p>No high-risk alerts recorded.</p>
                )}
                {evidenceUrl && (
                    <figure className="evidence-preview" style={styles.evidencePreview}>
                        <img src={evidenceUrl} alt="Encrypted alert evidence screenshot" />
                    </figure>
                )}
            </section>}

            {activeSection === 'reports' && <>
            <form onSubmit={loadReport} className="report-search" style={styles.form}>
                <label htmlFor="session-id">Session ID</label>
                <input
                    id="session-id"
                    type="number"
                    min="1"
                    value={sessionId}
                    onChange={(event) => setSessionId(event.target.value)}
                    required
                    style={styles.input}
                />
                <button type="submit" disabled={loading} style={styles.button}>
                    {loading ? 'Loading...' : 'Load report'}
                </button>
            </form>

            {message && <p role="status">{message}</p>}

            {report && (
                <section className="dashboard-panel" aria-label={`Report for session ${report.session_id}`}>
                    <div className="report-header" style={styles.reportHeader}>
                        <div>
                            <h2>Session {report.session_id}</h2>
                            <p>Status: {report.session_status}</p>
                            <p>
                                Started: {report.start_time
                                    ? formatDateTime(report.start_time)
                                    : 'Not started'}
                            </p>
                            <p>
                                Ended: {report.end_time
                                    ? formatDateTime(report.end_time)
                                    : 'Not submitted'}
                            </p>
                        </div>
                        <div className="report-downloads" style={styles.downloads}>
                            <button
                                type="button"
                                onClick={refreshReport}
                                disabled={loading}
                                style={styles.button}
                            >
                                {loading ? 'Refreshing...' : 'Refresh report'}
                            </button>
                            <button type="button" onClick={downloadCsv} style={styles.button}>
                                Download CSV
                            </button>
                            <button type="button" onClick={downloadJson} style={styles.button}>
                                Download JSON
                            </button>
                        </div>
                    </div>

                    <h3>Integrity indicator: {report.integrity_score}/100</h3>
                    <p><strong>Risk level:</strong> {report.risk_label}</p>
                    <p>
                        Face presence: {report.face_presence_ratio === null
                            ? 'No face samples recorded'
                            : `${Math.round(report.face_presence_ratio * 100)}% (${report.face_present_samples}/${report.total_samples} checks)`}
                    </p>
                    <p>Face presence score penalty: {report.face_presence_penalty} points</p>
                    <p style={styles.notice}>
                        A score of 60 or lower automatically disqualifies and ends the session.
                        Risk labels: Low (81-100), Medium (61-80), High (0-60).
                        Face presence can reduce the score by up to 20 points.
                        This rule-based indicator is not proof of misconduct.
                        Camera-unavailable events are reported but do not reduce the score.
                    </p>

                    <h3>Event summary ({report.total_events} total)</h3>
                    <div style={styles.summary}>
                        {Object.entries(report.event_counts).map(([eventType, count]) => (
                            <div key={eventType} style={styles.summaryItem}>
                                <strong>{count}</strong>
                                <span>{EVENT_LABELS[eventType] || eventType}</span>
                                <small>
                                    Score penalty: {report.score_penalties[eventType] ?? 0}
                                </small>
                            </div>
                        ))}
                    </div>

                    <h3>Event timeline</h3>
                    {report.events.length > 0 ? (
                        <table style={styles.table}>
                            <thead>
                                <tr>
                                    <th style={styles.cell}>Event</th>
                                    <th style={styles.cell}>Recorded at</th>
                                </tr>
                            </thead>
                            <tbody>
                                {report.events.map((item) => (
                                    <tr key={item.id}>
                                        <td style={styles.cell}>
                                            <strong>
                                                {EVENT_LABELS[item.event_type] || item.event_type}
                                            </strong>
                                            <br />
                                            <small>{item.event_type}</small>
                                        </td>
                                        <td style={styles.cell}>
                                            {formatDateTime(item.occurred_at)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    ) : (
                        <p>No events to show.</p>
                    )}
                </section>
            )}
            </>}
        </main>
    );
}

const styles = {
    container: { maxWidth: '1440px', margin: '24px auto', padding: '24px' },
    header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
    headerActions: { display: 'flex', gap: '8px', flexWrap: 'wrap' },
    form: { display: 'flex', alignItems: 'center', gap: '12px', margin: '18px 0' },
    analyticsSection: { margin: '28px 0', padding: '20px', background: '#f9fafb', borderRadius: '8px' },
    analyticsCharts: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '12px' },
    analyticsChart: { width: '100%', height: 'auto', background: 'white', borderRadius: '6px' },
    alertHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' },
    alertList: { display: 'grid', gap: '12px' },
    alertCard: { display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '16px', padding: '14px', background: 'white', border: '1px solid #ddd', borderRadius: '8px' },
    evidencePreview: { margin: '20px 0 0' },
    input: { padding: '8px', width: '140px' },
    button: { padding: '9px 14px', cursor: 'pointer' },
    reportHeader: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        gap: '16px',
        marginTop: '24px',
    },
    downloads: { display: 'flex', flexWrap: 'wrap', gap: '8px' },
    notice: { padding: '12px', background: '#fff7ed', borderRadius: '6px' },
    summary: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
        gap: '12px',
    },
    summaryItem: {
        display: 'grid',
        gap: '6px',
        padding: '14px',
        border: '1px solid #ddd',
        borderRadius: '8px',
    },
    table: { width: '100%', borderCollapse: 'collapse', textAlign: 'left' },
    cell: { borderBottom: '1px solid #ddd', padding: '10px' },
};
