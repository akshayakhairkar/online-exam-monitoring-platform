import { useEffect, useState } from 'react';
import { getPlatformAnalytics } from '../api/examGuardApi';
import Alert from '../components/Alert';
import PortalLayout from '../components/PortalLayout';
import { getApiErrorMessage } from '../utils/apiError';

const ANALYTICS_CHARTS = [
    {
        key: 'integrity_score_distribution',
        title: 'Integrity Score Distribution',
        description: 'Monitored sessions grouped by integrity-score range.',
    },
    {
        key: 'event_frequency_heatmap',
        title: 'Event Frequency Heatmap',
        description: 'Average monitoring-event counts by event type and risk category.',
    },
];

function isRecord(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonNegativeNumber(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function formatSessionCount(value) {
    return Number.isSafeInteger(value) && value >= 0 ? String(value) : 'Not available';
}

function formatAverageCount(value) {
    if (!isNonNegativeNumber(value)) return 'Not available';
    return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

function formatFacePresenceRatio(value) {
    if (!isNonNegativeNumber(value) || value > 1) return 'Not available';
    return `${(value * 100).toFixed(1)}%`;
}

export default function AdminDashboard() {
    const [analytics, setAnalytics] = useState(null);
    const [analyticsError, setAnalyticsError] = useState('');
    const [analyticsLoading, setAnalyticsLoading] = useState(true);
    const [unavailableCharts, setUnavailableCharts] = useState({});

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

    const analyticsSummaryCards = [];
    if (Number.isSafeInteger(analytics?.session_count) && analytics.session_count >= 0) {
        analyticsSummaryCards.push({
            label: 'Monitored sessions',
            value: analytics.session_count,
        });
    }
    if (Array.isArray(analytics?.risk_cohorts)) {
        analyticsSummaryCards.push({
            label: 'Risk cohorts',
            value: analytics.risk_cohorts.length,
        });
    }
    if (Array.isArray(analytics?.clusters?.profiles)) {
        analyticsSummaryCards.push({
            label: 'Detected clusters',
            value: analytics.clusters.profiles.length,
        });
    }
    const distribution = analytics?.integrity_score_distribution;
    if (
        Array.isArray(distribution)
        && distribution.length > 0
        && distribution.every((bucket) => (
            Number.isSafeInteger(bucket?.session_count)
            && bucket.session_count >= 0
        ))
    ) {
        analyticsSummaryCards.push({
            label: 'Sessions in score distribution',
            value: distribution.reduce((total, bucket) => total + bucket.session_count, 0),
        });
    }
    const riskCohorts = Array.isArray(analytics?.risk_cohorts)
        ? analytics.risk_cohorts.filter(isRecord)
        : [];
    const clusterProfiles = Array.isArray(analytics?.clusters?.profiles)
        ? analytics.clusters.profiles.filter(isRecord)
        : [];

    return (
        <PortalLayout
            area="admin"
            title="Platform Overview"
            description="Platform-level monitoring analytics and aggregated session trends."
        >
            <section
                className="report-integrity-section platform-analytics-overview"
                aria-labelledby="platform-analytics-heading"
            >
                <div className="report-section-heading">
                    <div>
                        <span className="eyebrow">PLATFORM OVERVIEW</span>
                        <h2 id="platform-analytics-heading">Analytics summary</h2>
                    </div>
                </div>
                {analyticsLoading && (
                    <section className="surface-card report-loading">
                        <span className="spinner spinner--dark" /> Loading platform analytics…
                    </section>
                )}
                {!analyticsLoading && analyticsError && <Alert>{analyticsError}</Alert>}
                {!analyticsLoading && !analyticsError && analytics?.session_count === 0 && (
                    <Alert tone="info" role="status">
                        No started sessions are available for analytics yet.
                    </Alert>
                )}
                {!analyticsLoading
                    && !analyticsError
                    && analytics?.session_count !== 0
                    && analyticsSummaryCards.length > 0 && (
                        <div
                            className="report-score-grid analytics-summary-grid"
                            aria-label="Platform analytics summary cards"
                        >
                            {analyticsSummaryCards.map(({ label, value }) => (
                                <article className="surface-card score-card score-card--events" key={label}>
                                    <span className="eyebrow">{label}</span>
                                    <strong className="report-total-event-count">{value}</strong>
                                </article>
                            ))}
                        </div>
                    )}
                {!analyticsLoading
                    && !analyticsError
                    && analytics?.session_count !== 0
                    && analyticsSummaryCards.length === 0 && (
                        <Alert tone="info" role="status">
                            Platform analytics summary data is not available.
                        </Alert>
                    )}
                {!analyticsLoading && !analyticsError && (
                    <div className="analytics-chart-grid">
                        {ANALYTICS_CHARTS.map(({ key, title, description }) => {
                            const chartImage = analytics?.charts?.[key];
                            const chartUnavailable = (
                                typeof chartImage !== 'string'
                                || !chartImage.trim()
                                || unavailableCharts[key]
                            );

                            return (
                                <article className="surface-card analytics-chart-card" key={key}>
                                    <h3>{title}</h3>
                                    <p>{description}</p>
                                    {chartUnavailable ? (
                                        <div className="analytics-chart-unavailable" role="status">
                                            This chart is currently unavailable.
                                        </div>
                                    ) : (
                                        <img
                                            src={`data:image/png;base64,${chartImage}`}
                                            alt={title}
                                            onError={() => {
                                                setUnavailableCharts((current) => ({
                                                    ...current,
                                                    [key]: true,
                                                }));
                                            }}
                                        />
                                    )}
                                </article>
                            );
                        })}
                    </div>
                )}
                {!analyticsLoading && !analyticsError && (
                    <>
                        <section
                            className="surface-card analytics-detail-section"
                            aria-labelledby="risk-cohort-heading"
                        >
                            <div className="report-section-heading">
                                <div>
                                    <span className="eyebrow">RISK COHORTS</span>
                                    <h2 id="risk-cohort-heading">Risk Cohort Summary</h2>
                                </div>
                            </div>
                            {riskCohorts.length === 0 ? (
                                <p className="analytics-summary-empty" role="status">
                                    No risk cohort data is available yet.
                                </p>
                            ) : (
                                <div className="table-scroll">
                                    <table className="report-table analytics-cohort-table">
                                        <thead>
                                            <tr>
                                                <th>Risk category</th>
                                                <th>Sessions</th>
                                                <th>Average face presence</th>
                                                <th>Average monitoring event counts</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {riskCohorts.map((cohort, index) => {
                                                const eventCounts = isRecord(cohort.average_event_counts)
                                                    ? Object.entries(cohort.average_event_counts)
                                                        .filter(([, count]) => isNonNegativeNumber(count))
                                                    : [];
                                                const riskLabel = (
                                                    typeof cohort.risk_label === 'string'
                                                    && cohort.risk_label.trim()
                                                )
                                                    ? cohort.risk_label
                                                    : 'Not available';

                                                return (
                                                    <tr key={`${riskLabel}-${index}`}>
                                                        <td>{riskLabel}</td>
                                                        <td>{formatSessionCount(cohort.session_count)}</td>
                                                        <td>
                                                            {formatFacePresenceRatio(
                                                                cohort.average_face_presence_ratio,
                                                            )}
                                                        </td>
                                                        <td className="analytics-cohort-events-cell">
                                                            {eventCounts.length > 0 ? (
                                                                <div className="analytics-event-counts">
                                                                    {eventCounts.map(([eventType, count]) => (
                                                                        <span
                                                                            className="analytics-event-count"
                                                                            key={eventType}
                                                                        >
                                                                            {eventType.replace(/_/g, ' ')}:
                                                                            {' '}{formatAverageCount(count)}
                                                                        </span>
                                                                    ))}
                                                                </div>
                                                            ) : 'Not available'}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </section>

                        <section
                            className="analytics-cluster-section"
                            aria-labelledby="session-cluster-heading"
                        >
                            <div className="report-section-heading">
                                <div>
                                    <span className="eyebrow">SESSION CLUSTERS</span>
                                    <h2 id="session-cluster-heading">Session Cluster Summary</h2>
                                </div>
                            </div>
                            {clusterProfiles.length === 0 ? (
                                <p className="analytics-summary-empty" role="status">
                                    No session cluster data is available yet.
                                </p>
                            ) : (
                                <div className="report-score-grid analytics-cluster-grid">
                                    {clusterProfiles.map((cluster, index) => {
                                        const riskCounts = isRecord(cluster.risk_counts)
                                            ? Object.entries(cluster.risk_counts)
                                                .filter(([, count]) => (
                                                    Number.isSafeInteger(count) && count >= 0
                                                ))
                                            : [];
                                        const clusterId = Number.isSafeInteger(cluster.cluster_id)
                                            ? String(cluster.cluster_id)
                                            : 'Not available';

                                        return (
                                            <article className="surface-card analytics-cluster-card" key={`${clusterId}-${index}`}>
                                                <div className="analytics-cluster-card__heading">
                                                    <h3>Cluster {clusterId}</h3>
                                                    <span>
                                                        {formatSessionCount(cluster.session_count)} sessions
                                                    </span>
                                                </div>
                                                <h4>Risk distribution</h4>
                                                {riskCounts.length > 0 ? (
                                                    <dl className="analytics-cluster-risk-list">
                                                        {riskCounts.map(([riskLabel, count]) => (
                                                            <div key={riskLabel}>
                                                                <dt>{riskLabel}</dt>
                                                                <dd>{count}</dd>
                                                            </div>
                                                        ))}
                                                    </dl>
                                                ) : (
                                                    <p className="analytics-summary-empty">
                                                        Risk distribution is not available.
                                                    </p>
                                                )}
                                            </article>
                                        );
                                    })}
                                </div>
                            )}
                        </section>
                    </>
                )}
            </section>
        </PortalLayout>
    );
}
