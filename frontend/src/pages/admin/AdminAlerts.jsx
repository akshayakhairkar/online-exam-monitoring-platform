import { useEffect, useRef, useState } from 'react';
import {
    getAdminAlertEvidence,
    getAdminAlerts,
    updateAdminAlertStatus,
} from '../../api/examGuardApi';
import Alert from '../../components/Alert';
import PortalLayout from '../../components/PortalLayout';
import { getApiErrorMessage } from '../../utils/apiError';
import formatDateTime from '../../utils/formatDateTime';

const STATUS_FILTERS = [
    { label: 'All', value: 'ALL' },
    { label: 'Open', value: 'OPEN' },
    { label: 'Reviewed', value: 'REVIEWED' },
    { label: 'Resolved', value: 'RESOLVED' },
];
const EDITABLE_STATUSES = STATUS_FILTERS.filter(({ value }) => value !== 'ALL');

function getStatusLabel(status) {
    if (typeof status !== 'string' || !status.trim()) return 'Unknown';
    const normalizedStatus = status.toUpperCase();
    const filter = STATUS_FILTERS.find(({ value }) => value === normalizedStatus);
    return filter ? filter.label : status;
}

function getStatusClass(status) {
    if (typeof status !== 'string') return 'unknown';
    const normalizedStatus = status.toLowerCase();
    return ['open', 'reviewed', 'resolved'].includes(normalizedStatus)
        ? normalizedStatus
        : 'unknown';
}

function AlertStatusBadge({ status }) {
    return (
        <span className={`status-badge admin-alert-status admin-alert-status--${getStatusClass(status)}`}>
            <span className="status-badge__dot" />
            {getStatusLabel(status)}
        </span>
    );
}

function AlertStatusSelect({ alertId, status, isUpdating, disabled, onStatusChange }) {
    return (
        <div className="admin-alert-status-actions" aria-busy={isUpdating}>
            <select
                className="admin-alert-status-select"
                aria-label={`Update status for alert ${alertId}`}
                value={status || ''}
                disabled={disabled}
                onChange={(event) => onStatusChange(alertId, event.target.value)}
            >
                {EDITABLE_STATUSES.map(({ label, value }) => (
                    <option key={value} value={value}>{label}</option>
                ))}
            </select>
            {isUpdating && (
                <span className="admin-alert-update-state" role="status">
                    Updating…
                </span>
            )}
        </div>
    );
}

function getEvidenceErrorMessage(error) {
    if (error.response?.status === 404) {
        return 'Evidence is unavailable or has expired.';
    }
    if (error.response?.status === 503) {
        return 'Evidence could not be retrieved right now. Please try again later.';
    }
    return getApiErrorMessage(error, 'Could not load evidence. Please try again.');
}

export default function AdminAlerts() {
    const [alerts, setAlerts] = useState([]);
    const [activeFilter, setActiveFilter] = useState('ALL');
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [updateError, setUpdateError] = useState('');
    const [updatingAlertId, setUpdatingAlertId] = useState(null);
    const updatingAlertIdRef = useRef(null);
    const [evidenceDialog, setEvidenceDialog] = useState(null);
    const [loadingEvidenceId, setLoadingEvidenceId] = useState(null);
    const evidenceObjectUrlRef = useRef(null);
    const evidenceRequestRef = useRef(null);

    useEffect(() => {
        let active = true;

        async function loadAlerts() {
            try {
                const { data } = await getAdminAlerts();
                if (!Array.isArray(data)) {
                    if (active) setError('The API returned an unexpected alert list.');
                    return;
                }
                if (active) setAlerts(data);
            } catch (requestError) {
                if (active) {
                    setError(getApiErrorMessage(requestError, 'Could not load integrity alerts.'));
                }
            } finally {
                if (active) setLoading(false);
            }
        }

        void loadAlerts();
        return () => {
            active = false;
        };
    }, []);

    useEffect(() => () => {
        evidenceRequestRef.current = null;
        if (evidenceObjectUrlRef.current) {
            URL.revokeObjectURL(evidenceObjectUrlRef.current);
            evidenceObjectUrlRef.current = null;
        }
    }, []);

    async function handleStatusChange(alertId, status) {
        if (updatingAlertIdRef.current !== null) return;

        const currentAlert = alerts.find((alert) => alert?.id === alertId);
        if (!currentAlert || currentAlert.status === status) return;

        updatingAlertIdRef.current = alertId;
        setUpdatingAlertId(alertId);
        setUpdateError('');
        try {
            const { data } = await updateAdminAlertStatus(alertId, status);
            const confirmedStatus = typeof data?.status === 'string' ? data.status : status;
            setAlerts((currentAlerts) => currentAlerts.map((alert) => (
                alert?.id === alertId ? { ...alert, status: confirmedStatus } : alert
            )));
        } catch (requestError) {
            setUpdateError(
                getApiErrorMessage(requestError, 'Could not update the alert status.'),
            );
        } finally {
            updatingAlertIdRef.current = null;
            setUpdatingAlertId(null);
        }
    }

    async function handleViewEvidence(alertId) {
        if (evidenceRequestRef.current !== null) return;

        if (evidenceObjectUrlRef.current) {
            URL.revokeObjectURL(evidenceObjectUrlRef.current);
            evidenceObjectUrlRef.current = null;
        }
        const requestToken = {};
        evidenceRequestRef.current = requestToken;
        setLoadingEvidenceId(alertId);
        setEvidenceDialog({ alertId, url: null, error: '' });
        try {
            const { data } = await getAdminAlertEvidence(alertId);
            if (evidenceRequestRef.current !== requestToken) return;

            const mediaType = data instanceof Blob
                ? data.type.split(';')[0].trim().toLowerCase()
                : '';
            if (!['image/jpeg', 'image/png'].includes(mediaType)) {
                setEvidenceDialog({
                    alertId,
                    url: null,
                    error: 'The evidence image could not be displayed.',
                });
                return;
            }

            const url = URL.createObjectURL(data);
            evidenceObjectUrlRef.current = url;
            setEvidenceDialog({ alertId, url, error: '' });
        } catch (requestError) {
            if (evidenceRequestRef.current === requestToken) {
                setEvidenceDialog({
                    alertId,
                    url: null,
                    error: getEvidenceErrorMessage(requestError),
                });
            }
        } finally {
            if (evidenceRequestRef.current === requestToken) {
                evidenceRequestRef.current = null;
                setLoadingEvidenceId(null);
            }
        }
    }

    function closeEvidencePreview() {
        evidenceRequestRef.current = null;
        setLoadingEvidenceId(null);
        if (evidenceObjectUrlRef.current) {
            URL.revokeObjectURL(evidenceObjectUrlRef.current);
            evidenceObjectUrlRef.current = null;
        }
        setEvidenceDialog(null);
    }

    function handleEvidenceImageError() {
        if (evidenceObjectUrlRef.current) {
            URL.revokeObjectURL(evidenceObjectUrlRef.current);
            evidenceObjectUrlRef.current = null;
        }
        setEvidenceDialog((current) => current && ({
            ...current,
            url: null,
            error: 'The evidence image could not be displayed.',
        }));
    }

    const visibleAlerts = activeFilter === 'ALL'
        ? alerts
        : alerts.filter((alert) => (
            typeof alert?.status === 'string'
            && alert.status.toUpperCase() === activeFilter
        ));
    const alertRows = visibleAlerts.map((item, index) => ({
        key: item?.id ?? `alert-${index}`,
        id: item?.id ?? '—',
        sessionId: item?.session_id ?? '—',
        triggerEventType: item?.trigger_event_type || '',
        riskCategory: item?.risk_label || '—',
        status: item?.status,
        createdAt: formatDateTime(item?.created_at),
        evidence: item?.evidence_available ? 'Available' : 'Not available',
        evidenceAvailable: Boolean(item?.evidence_available),
        evidenceExpiresAt: formatDateTime(item?.evidence_expires_at),
    }));

    return (
        <PortalLayout
            area="admin"
            title="Integrity Alerts"
            description="Review integrity alerts and check whether evidence is available."
        >
            {loading && (
                <section className="surface-card report-loading" role="status">
                    <span className="spinner spinner--dark" /> Loading integrity alerts…
                </section>
            )}

            {!loading && error && <Alert>{error}</Alert>}

            {!loading && !error && (
                <>
                    <section className="surface-card admin-alerts-card" aria-label="Integrity alerts">
                        <div className="admin-alerts-filters" role="group" aria-label="Filter alerts by status">
                            {STATUS_FILTERS.map(({ label, value }) => (
                                <button
                                    className={`button button--small ${activeFilter === value
                                        ? 'button--primary'
                                        : 'button--outline'}`}
                                    type="button"
                                    aria-pressed={activeFilter === value}
                                    key={value}
                                    onClick={() => setActiveFilter(value)}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>

                        {alerts.length === 0 ? (
                            <Alert tone="info" role="status">
                                No integrity alerts are available.
                            </Alert>
                        ) : alertRows.length === 0 ? (
                            <Alert tone="info" role="status">
                                No alerts match the selected status.
                            </Alert>
                        ) : (
                            <>
                                {updateError && <Alert>{updateError}</Alert>}
                                <div className="table-scroll admin-alerts-table-view">
                                    <table className="report-table admin-alerts-table">
                                        <thead>
                                            <tr>
                                                <th>Alert ID</th>
                                                <th>Session ID</th>
                                                <th>Trigger event</th>
                                                <th>Risk category</th>
                                                <th>Status</th>
                                                <th>Created</th>
                                                <th>Evidence</th>
                                                <th>Evidence expires</th>
                                                <th>Preview</th>
                                                <th>Update status</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {alertRows.map((item) => (
                                                <tr key={item.key}>
                                                    <td>{item.id}</td>
                                                    <td>{item.sessionId}</td>
                                                    <td>
                                                        {item.triggerEventType
                                                            ? <code>{item.triggerEventType}</code>
                                                            : '—'}
                                                    </td>
                                                    <td>{item.riskCategory}</td>
                                                    <td><AlertStatusBadge status={item.status} /></td>
                                                    <td>{item.createdAt}</td>
                                                    <td>{item.evidence}</td>
                                                    <td>{item.evidenceExpiresAt}</td>
                                                    <td>
                                                        {item.evidenceAvailable ? (
                                                            <button
                                                                className="button button--outline button--small admin-alert-evidence-button"
                                                                type="button"
                                                                disabled={loadingEvidenceId !== null}
                                                                onClick={() => void handleViewEvidence(item.id)}
                                                            >
                                                                {loadingEvidenceId === item.id ? 'Loading…' : 'View Evidence'}
                                                            </button>
                                                        ) : '—'}
                                                    </td>
                                                    <td>
                                                        <AlertStatusSelect
                                                            alertId={item.key}
                                                            status={item.status}
                                                            isUpdating={updatingAlertId === item.key}
                                                            disabled={updatingAlertId !== null}
                                                            onStatusChange={handleStatusChange}
                                                        />
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                                <div className="admin-alerts-mobile-list" aria-label="Integrity alert cards">
                                    {alertRows.map((item) => (
                                        <article className="admin-alert-mobile-card" key={item.key}>
                                            <div className="admin-alert-mobile-card__heading">
                                                <h2>Alert #{item.id}</h2>
                                                <AlertStatusBadge status={item.status} />
                                            </div>
                                            <dl className="admin-alert-mobile-card__details">
                                                <div>
                                                    <dt>Session ID</dt>
                                                    <dd>{item.sessionId}</dd>
                                                </div>
                                                <div>
                                                    <dt>Trigger event</dt>
                                                    <dd>
                                                        {item.triggerEventType
                                                            ? <code>{item.triggerEventType}</code>
                                                            : '—'}
                                                    </dd>
                                                </div>
                                                <div>
                                                    <dt>Risk category</dt>
                                                    <dd>{item.riskCategory}</dd>
                                                </div>
                                                <div>
                                                    <dt>Created</dt>
                                                    <dd>{item.createdAt}</dd>
                                                </div>
                                                <div>
                                                    <dt>Evidence</dt>
                                                    <dd>{item.evidence}</dd>
                                                </div>
                                                <div>
                                                    <dt>Evidence expires</dt>
                                                    <dd>{item.evidenceExpiresAt}</dd>
                                                </div>
                                                {item.evidenceAvailable && (
                                                    <div>
                                                        <dt>Evidence preview</dt>
                                                        <dd>
                                                            <button
                                                                className="button button--outline button--small admin-alert-evidence-button"
                                                                type="button"
                                                                disabled={loadingEvidenceId !== null}
                                                                onClick={() => void handleViewEvidence(item.id)}
                                                            >
                                                                {loadingEvidenceId === item.id ? 'Loading…' : 'View Evidence'}
                                                            </button>
                                                        </dd>
                                                    </div>
                                                )}
                                                <div>
                                                    <dt>Update status</dt>
                                                    <dd>
                                                        <AlertStatusSelect
                                                            alertId={item.key}
                                                            status={item.status}
                                                            isUpdating={updatingAlertId === item.key}
                                                            disabled={updatingAlertId !== null}
                                                            onStatusChange={handleStatusChange}
                                                        />
                                                    </dd>
                                                </div>
                                            </dl>
                                        </article>
                                    ))}
                                </div>
                            </>
                        )}
                    </section>
                </>
            )}
            {evidenceDialog && (
                <div className="admin-evidence-backdrop">
                    <section
                        className="admin-evidence-dialog"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="admin-evidence-dialog-title"
                    >
                        <div className="admin-evidence-dialog__header">
                            <h2 id="admin-evidence-dialog-title">
                                Evidence for Alert #{evidenceDialog.alertId}
                            </h2>
                            <button
                                className="button button--outline button--small"
                                type="button"
                                onClick={closeEvidencePreview}
                                aria-label="Close evidence preview"
                            >
                                Close
                            </button>
                        </div>
                        <div className="admin-evidence-dialog__body">
                            {loadingEvidenceId === evidenceDialog.alertId ? (
                                <div className="admin-evidence-loading" role="status">
                                    <span className="spinner spinner--dark" />
                                    Loading evidence…
                                </div>
                            ) : evidenceDialog.error ? (
                                <Alert>{evidenceDialog.error}</Alert>
                            ) : (
                                <img
                                    className="admin-evidence-preview"
                                    src={evidenceDialog.url}
                                    alt={`Evidence for alert ${evidenceDialog.alertId}`}
                                    onError={handleEvidenceImageError}
                                />
                            )}
                        </div>
                    </section>
                </div>
            )}
        </PortalLayout>
    );
}
