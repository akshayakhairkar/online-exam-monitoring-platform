import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getPlatformAnalytics } from '../api/examGuardApi';
import Alert from '../components/Alert';
import PortalLayout from '../components/PortalLayout';
import StatusBadge from '../components/StatusBadge';
import { getApiErrorMessage } from '../utils/apiError';
import { downloadFile, toCsv } from '../utils/exportFiles';
import formatDateTime from '../utils/formatDateTime';

const EVENT_LABELS = {
    TAB_HIDDEN: 'Tab hidden',
    WINDOW_BLUR: 'Window lost focus',
    FACE_MISSING: 'Face missing',
    CAMERA_UNAVAILABLE: 'Camera unavailable',
};

function formatCount(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value.toLocaleString() : '—';
}

function formatScore(value) {
    return typeof value === 'number' && Number.isFinite(value)
        ? `${value.toFixed(1)} / 100`
        : '—';
}

function formatFacePresence(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
        ? `${(value * 100).toFixed(1)}%`
        : 'Not recorded';
}

function formatTrendDate(value) {
    const date = new Date(`${value}T00:00:00Z`);
    return Number.isNaN(date.getTime())
        ? value
        : new Intl.DateTimeFormat(undefined, { month: 'numeric', day: 'numeric' }).format(date);
}

function AnalyticsChart({ title, description, data, vertical = false }) {
    const maximum = Math.max(1, ...data.map((item) => item.value));

    return (
        <section className="surface-card analytics-chart-card" aria-label={title}>
            <div className="analytics-chart-card__heading">
                <h3>{title}</h3>
                <p>{description}</p>
            </div>
            {data.length === 0 ? (
                <p className="analytics-summary-empty">No data to display.</p>
            ) : (
                <ul className={`analytics-bars${vertical ? ' analytics-bars--vertical' : ''}`}>
                    {data.map(({ label, value, fullLabel }) => (
                        <li key={label} title={fullLabel || label}>
                            {vertical ? (
                                <>
                                    <strong>{formatCount(value)}</strong>
                                    <div
                                        className="analytics-bar-track analytics-bar-track--vertical"
                                        role="progressbar"
                                        aria-label={`${fullLabel || label}: ${value} sessions`}
                                        aria-valuemin="0"
                                        aria-valuemax={maximum}
                                        aria-valuenow={value}
                                    >
                                        <span style={{ height: `${(value / maximum) * 100}%` }} />
                                    </div>
                                    <span className="analytics-bar-label">{label}</span>
                                </>
                            ) : (
                                <>
                                    <div className="analytics-bar-heading">
                                        <span>{label}</span>
                                        <strong>{formatCount(value)}</strong>
                                    </div>
                                    <div
                                        className="analytics-bar-track"
                                        role="progressbar"
                                        aria-label={`${label}: ${value}`}
                                        aria-valuemin="0"
                                        aria-valuemax={maximum}
                                        aria-valuenow={value}
                                    >
                                        <span style={{ width: `${(value / maximum) * 100}%` }} />
                                    </div>
                                </>
                            )}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

function isValidCount(value) {
    return Number.isSafeInteger(value) && value >= 0;
}

function heatColor(value, maximum) {
    const intensity = maximum > 0 ? Math.min(value / maximum, 1) : 0;
    const pale = [237, 246, 244];
    const strong = [32, 117, 101];
    const color = pale.map((channel, index) => (
        Math.round(channel + (strong[index] - channel) * intensity)
    ));
    return {
        backgroundColor: `rgb(${color.join(', ')})`,
        color: intensity > 0.58 ? '#fff' : '#29423d',
    };
}

function EventFrequencyHeatmap({ heatmap }) {
    const eventTypes = Array.isArray(heatmap?.event_types) ? heatmap.event_types : [];
    const riskLevels = Array.isArray(heatmap?.risk_levels) ? heatmap.risk_levels : [];
    const values = Array.isArray(heatmap?.average_counts) ? heatmap.average_counts : [];
    const sessionCounts = heatmap?.session_counts || {};
    const availableValues = values.flat().filter(
        (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0,
    );
    const maximum = Math.max(0, ...availableValues);

    return (
        <section className="surface-card analytics-heatmap" aria-labelledby="analytics-heatmap-heading">
            <div className="report-section-heading">
                <div>
                    <span className="eyebrow">EVENT PATTERNS</span>
                    <h2 id="analytics-heatmap-heading">Event frequency heatmap</h2>
                </div>
            </div>
            <p className="analytics-explainer">
                Compare average monitoring-event counts per session across score-derived risk tiers.
                Because the tiers use these same signals, this view is descriptive—not independent evidence.
            </p>
            {eventTypes.length === 0 || riskLevels.length === 0 ? (
                <p className="analytics-summary-empty">Heatmap data is not available.</p>
            ) : (
                <>
                    <div className="table-scroll">
                        <table className="analytics-heatmap-table">
                            <caption>Average count of each event type per session</caption>
                            <thead>
                                <tr>
                                    <th scope="col">Event type</th>
                                    {riskLevels.map((risk) => (
                                        <th scope="col" key={risk}>
                                            <span>{risk}</span>
                                            <small>
                                                n={formatCount(sessionCounts[risk])}
                                            </small>
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                {eventTypes.map((eventType, rowIndex) => (
                                    <tr key={eventType}>
                                        <th scope="row">
                                            {EVENT_LABELS[eventType] || eventType.replace(/_/g, ' ')}
                                        </th>
                                        {riskLevels.map((risk, columnIndex) => {
                                            const value = values[rowIndex]?.[columnIndex];
                                            const cohortCount = sessionCounts[risk];
                                            const validValue = (
                                                typeof value === 'number'
                                                && Number.isFinite(value)
                                                && value >= 0
                                            );
                                            return (
                                                <td
                                                    key={risk}
                                                    style={validValue ? heatColor(value, maximum) : undefined}
                                                    title={cohortCount > 0 && validValue
                                                        ? `${value.toFixed(2)} average events per session`
                                                        : 'No sessions in this tier'}
                                                >
                                                    {cohortCount > 0 && validValue ? value.toFixed(2) : '—'}
                                                </td>
                                            );
                                        })}
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="analytics-heatmap-legend" aria-label="Heatmap scale">
                        <span>Lower average</span>
                        <span className="analytics-heatmap-legend__scale" aria-hidden="true" />
                        <span>Higher average</span>
                    </div>
                </>
            )}
        </section>
    );
}

function ClusterProfiles({ clusters }) {
    const profiles = Array.isArray(clusters?.profiles) ? clusters.profiles : [];

    return (
        <section className="analytics-clusters" aria-labelledby="analytics-clusters-heading">
            <div className="report-section-heading">
                <div>
                    <span className="eyebrow">EXPLORATORY GROUPING</span>
                    <h2 id="analytics-clusters-heading">K-means session clusters</h2>
                </div>
            </div>
            <p className="analytics-explainer">
                Groups sessions with similar monitoring-event counts and face-presence ratios.
                It finds up to three patterns; use the profiles to spot recurring behavior, not to infer misconduct.
                Cluster numbers are arbitrary and are not risk labels.
            </p>
            <p className="analytics-cluster-method">
                Features are standardized before clustering. Missing face-presence values were median-imputed
                (0.5 if all values are missing) for
                {` ${formatCount(clusters?.imputed_face_presence_count)}`} session(s).
            </p>
            {profiles.length === 0 ? (
                <p className="analytics-summary-empty">Not enough session data to form clusters.</p>
            ) : (
                <div className="analytics-cluster-grid">
                    {profiles.map((profile) => {
                        const averageEvents = profile.average_event_counts
                            && typeof profile.average_event_counts === 'object'
                            ? Object.entries(profile.average_event_counts)
                            : [];
                        return (
                            <article className="surface-card analytics-cluster-card" key={profile.cluster_id}>
                                <div className="analytics-cluster-card__heading">
                                    <h3>Cluster {profile.cluster_id + 1}</h3>
                                    <strong>{formatCount(profile.session_count)} sessions</strong>
                                </div>
                                <dl className="analytics-cluster-metrics">
                                    <div>
                                        <dt>Average integrity indicator</dt>
                                        <dd>{formatScore(profile.average_integrity_score)}</dd>
                                    </div>
                                    <div>
                                        <dt>Average face presence</dt>
                                        <dd>{formatFacePresence(profile.average_face_presence_ratio)}</dd>
                                    </div>
                                </dl>
                                <h4>Average events per session</h4>
                                <ul className="analytics-cluster-events">
                                    {averageEvents.map(([eventType, count]) => (
                                        <li key={eventType}>
                                            <span>{EVENT_LABELS[eventType] || eventType.replace(/_/g, ' ')}</span>
                                            <strong>
                                                {typeof count === 'number' && Number.isFinite(count)
                                                    ? count.toFixed(2)
                                                    : '—'}
                                            </strong>
                                        </li>
                                    ))}
                                </ul>
                            </article>
                        );
                    })}
                </div>
            )}
        </section>
    );
}

export default function AdminDashboard() {
    const [analytics, setAnalytics] = useState(null);
    const [analyticsError, setAnalyticsError] = useState('');
    const [analyticsLoading, setAnalyticsLoading] = useState(true);

    useEffect(() => {
        let active = true;

        async function loadAnalytics() {
            try {
                const { data } = await getPlatformAnalytics();
                if (active) setAnalytics(data);
            } catch (requestError) {
                if (active) {
                    setAnalyticsError(
                        getApiErrorMessage(requestError, 'Could not load platform analytics.'),
                    );
                }
            } finally {
                if (active) setAnalyticsLoading(false);
            }
        }

        void loadAnalytics();
        return () => {
            active = false;
        };
    }, []);

    const trend = Array.isArray(analytics?.sessions_over_time)
        ? analytics.sessions_over_time
            .filter((item) => typeof item?.date === 'string' && isValidCount(item.session_count))
            .map((item) => ({
                label: formatTrendDate(item.date),
                fullLabel: item.date,
                value: item.session_count,
            }))
        : [];
    const statuses = Array.isArray(analytics?.session_status_distribution)
        ? analytics.session_status_distribution
            .filter((item) => typeof item?.status === 'string' && isValidCount(item.session_count))
            .map((item) => ({
                label: item.status.replace(/_/g, ' '),
                value: item.session_count,
            }))
        : [];
    const scoreDistribution = Array.isArray(analytics?.integrity_score_distribution)
        ? analytics.integrity_score_distribution
            .filter((item) => typeof item?.bucket === 'string' && isValidCount(item.session_count))
            .map((item) => ({
                label: item.bucket,
                value: item.session_count,
            }))
        : [];
    const eventCounts = Array.isArray(analytics?.event_counts)
        ? analytics.event_counts
            .filter((item) => typeof item?.event_type === 'string' && isValidCount(item.count))
            .map((item) => ({
                label: EVENT_LABELS[item.event_type] || item.event_type.replace(/_/g, ' '),
                value: item.count,
            }))
        : [];
    const recentSessions = Array.isArray(analytics?.recent_sessions)
        ? analytics.recent_sessions.filter((session) => (
            Number.isSafeInteger(session?.session_id)
            && typeof session.status === 'string'
        ))
        : [];

    function downloadAnalyticsJson() {
        if (!analytics) return;
        downloadFile(
            JSON.stringify(analytics, null, 2),
            'examguard-analytics.json',
            'application/json',
        );
    }

    function downloadAnalyticsCsv() {
        if (!analytics) return;
        const sessions = analytics.session_summaries || [];
        const eventTypes = Object.keys(sessions[0]?.event_counts || {});
        const rows = [
            [
                'Session ID',
                'Status',
                'Started at',
                'Integrity score',
                'Risk label',
                'Total events',
                'Face presence ratio',
                'Cluster ID',
                ...eventTypes,
            ],
            ...sessions.map((session) => [
                session.session_id,
                session.status,
                session.start_time,
                session.integrity_score,
                session.risk_label,
                session.total_events,
                session.face_presence_ratio ?? '',
                session.cluster_id,
                ...eventTypes.map((eventType) => session.event_counts[eventType] ?? 0),
            ]),
        ];
        downloadFile(toCsv(rows), 'examguard-session-analytics.csv', 'text/csv;charset=utf-8');
    }

    return (
        <PortalLayout
            area="admin"
            title="Platform Overview"
            description="A clear overview of exam activity and monitoring signals."
        >
            <section className="platform-analytics-overview" aria-labelledby="platform-analytics-heading">
                <div className="report-section-heading">
                    <div>
                        <span className="eyebrow">PLATFORM OVERVIEW</span>
                        <h2 id="platform-analytics-heading">Analytics summary</h2>
                    </div>
                    {!analyticsLoading && analytics && (
                        <div className="download-actions">
                            <button
                                className="button button--outline button--small"
                                type="button"
                                onClick={downloadAnalyticsCsv}
                            >
                                Export sessions CSV
                            </button>
                            <button
                                className="button button--outline button--small"
                                type="button"
                                onClick={downloadAnalyticsJson}
                            >
                                Export analytics JSON
                            </button>
                        </div>
                    )}
                </div>

                {analyticsLoading && (
                    <section className="surface-card report-loading">
                        <span className="spinner spinner--dark" /> Loading platform analytics…
                    </section>
                )}
                {!analyticsLoading && analyticsError && <Alert>{analyticsError}</Alert>}
                {!analyticsLoading && !analyticsError && analytics && (
                    <>
                        <div className="report-score-grid analytics-summary-grid" aria-label="Key exam metrics">
                            <article className="surface-card score-card score-card--events">
                                <span className="eyebrow">STARTED SESSIONS</span>
                                <strong className="report-total-event-count">
                                    {formatCount(analytics.session_count)}
                                </strong>
                            </article>
                            <article className="surface-card score-card score-card--events">
                                <span className="eyebrow">SUBMITTED SESSIONS</span>
                                <strong className="report-total-event-count">
                                    {formatCount(analytics.submitted_count)}
                                </strong>
                            </article>
                            <article className="surface-card score-card score-card--events">
                                <span className="eyebrow">AVERAGE INTEGRITY INDICATOR</span>
                                <strong className="report-total-event-count">
                                    {formatScore(analytics.average_integrity_score)}
                                </strong>
                            </article>
                            <article className="surface-card score-card score-card--events analytics-review-card">
                                <span className="eyebrow">AT OR BELOW 60 — REVIEW SIGNAL</span>
                                <strong className="report-total-event-count">
                                    {formatCount(analytics.review_count)}
                                </strong>
                            </article>
                        </div>

                        {analytics.session_count === 0 && (
                            <Alert tone="info" role="status">
                                No started exam sessions are available yet. Analytics will appear here once a session begins.
                            </Alert>
                        )}

                        <div className="analytics-chart-grid">
                            <AnalyticsChart
                                title="Sessions started — last 14 days"
                                description="Daily count of sessions that began in the selected window."
                                data={trend}
                                vertical
                            />
                            <AnalyticsChart
                                title="Session status"
                                description="Started sessions grouped by their current status."
                                data={statuses}
                            />
                            <AnalyticsChart
                                title="Integrity indicator distribution"
                                description="Sessions grouped by the score range calculated from recorded events and face presence."
                                data={scoreDistribution}
                            />
                            <AnalyticsChart
                                title="Monitoring events by type"
                                description="Total recorded monitoring events across started sessions."
                                data={eventCounts}
                            />
                        </div>

                        <div className="analytics-exploratory-grid">
                            <EventFrequencyHeatmap heatmap={analytics.event_frequency_heatmap} />
                            <ClusterProfiles clusters={analytics.clusters} />
                        </div>

                        <section className="surface-card analytics-recent-sessions" aria-labelledby="recent-sessions-heading">
                            <div className="report-section-heading">
                                <div>
                                    <span className="eyebrow">LATEST ACTIVITY</span>
                                    <h2 id="recent-sessions-heading">Recent sessions</h2>
                                </div>
                            </div>
                            {recentSessions.length === 0 ? (
                                <p className="analytics-summary-empty">No recent sessions to show.</p>
                            ) : (
                                <div className="table-scroll">
                                    <table className="report-table">
                                        <thead>
                                            <tr>
                                                <th>Session</th>
                                                <th>Status</th>
                                                <th>Started</th>
                                                <th>Integrity indicator</th>
                                                <th>Events</th>
                                                <th>Pattern</th>
                                                <th>Report</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {recentSessions.map((session) => (
                                                <tr key={session.session_id}>
                                                    <td>#{session.session_id}</td>
                                                    <td><StatusBadge status={session.status} /></td>
                                                    <td>{formatDateTime(session.start_time)}</td>
                                                    <td>{formatScore(session.integrity_score)}</td>
                                                    <td>{formatCount(session.total_events)}</td>
                                                    <td>
                                                        {Number.isSafeInteger(session.cluster_id)
                                                            ? `Cluster ${session.cluster_id + 1}`
                                                            : '—'}
                                                    </td>
                                                    <td>
                                                        <Link
                                                            className="analytics-report-link"
                                                            to={`/admin/reports?session_id=${session.session_id}`}
                                                        >
                                                            Open report
                                                        </Link>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </section>
                        <p className="analytics-disclaimer">
                            Integrity indicators are decision-support signals for human review, not proof of misconduct.
                        </p>
                    </>
                )}
            </section>
        </PortalLayout>
    );
}
