import { Suspense, lazy, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getSession, recordMonitoringEvent, updateSession } from '../api/examGuardApi';
import Alert from '../components/Alert';
import LoadingButton from '../components/LoadingButton';
import PortalLayout from '../components/PortalLayout';
import StatusBadge from '../components/StatusBadge';
import { getApiErrorMessage } from '../utils/apiError';
import formatDateTime from '../utils/formatDateTime';

const SESSION_STORAGE_KEY = 'examguard:last-session-id';
const FacePresenceMonitor = lazy(() => import('./components/FacePresenceMonitor'));

export default function CandidateSession() {
    const { sessionId } = useParams();
    const [sessionRecord, setSessionRecord] = useState(null);
    const [loadedSessionId, setLoadedSessionId] = useState('');
    const [pendingAction, setPendingAction] = useState('');
    const [error, setError] = useState('');
    const [confirmSubmit, setConfirmSubmit] = useState(false);
    const session = sessionRecord?.id === sessionId ? sessionRecord.data : null;
    const loading = loadedSessionId !== sessionId;

    useEffect(() => {
        let mounted = true;
        getSession(sessionId)
            .then(({ data }) => {
                if (!mounted) return;
                setSessionRecord({ id: sessionId, data });
                sessionStorage.setItem(SESSION_STORAGE_KEY, String(data.id));
            })
            .catch((requestError) => {
                if (mounted) setError(getApiErrorMessage(requestError, 'Could not load this session.'));
            })
            .finally(() => {
                if (mounted) setLoadedSessionId(sessionId);
            });
        return () => { mounted = false; };
    }, [sessionId]);

    useEffect(() => {
        if (!session || session.status !== 'IN_PROGRESS') return undefined;

        let focusLossReported = false;
        let blurTimeoutId;

        async function reportFocusLoss(eventType) {
            if (focusLossReported) return;
            focusLossReported = true;
            try {
                await recordMonitoringEvent(session.id, eventType);
            } catch (requestError) {
                if (requestError.response?.status !== 429) {
                    setError(getApiErrorMessage(requestError, 'Could not record the monitoring event.'));
                }
            }
        }

        function handleVisibilityChange() {
            if (document.visibilityState === 'hidden') {
                if (blurTimeoutId) {
                    window.clearTimeout(blurTimeoutId);
                    blurTimeoutId = undefined;
                }
                void reportFocusLoss('TAB_HIDDEN');
            } else {
                focusLossReported = false;
            }
        }

        function handleWindowBlur() {
            if (blurTimeoutId) window.clearTimeout(blurTimeoutId);
            blurTimeoutId = window.setTimeout(() => {
                blurTimeoutId = undefined;
                void reportFocusLoss(
                    document.visibilityState === 'hidden' ? 'TAB_HIDDEN' : 'WINDOW_BLUR',
                );
            }, 200);
        }

        function handleWindowFocus() {
            focusLossReported = false;
        }

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('blur', handleWindowBlur);
        window.addEventListener('focus', handleWindowFocus);

        return () => {
            if (blurTimeoutId) window.clearTimeout(blurTimeoutId);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('blur', handleWindowBlur);
            window.removeEventListener('focus', handleWindowFocus);
        };
    }, [session]);

    async function handleAction(action) {
        setPendingAction(action);
        setError('');
        try {
            const { data } = await updateSession(sessionId, action);
            setSessionRecord({ id: sessionId, data });
            setConfirmSubmit(false);
        } catch (requestError) {
            setError(getApiErrorMessage(requestError, `Could not ${action} this session.`));
        } finally {
            setPendingAction('');
        }
    }

    return (
        <PortalLayout
            area="candidate"
            title="Monitored session"
            description="Session status and monitoring activity reported by the API."
        >
            {error && <Alert>{error}</Alert>}
            {loading ? (
                <section className="surface-card session-loading">
                    <span className="spinner spinner--dark" /> Loading session details…
                </section>
            ) : !session ? (
                <section className="surface-card session-error-state">
                    <span className="empty-state-icon" aria-hidden="true">!</span>
                    <h2>Session unavailable</h2>
                    <p>This session may not exist or may belong to another candidate account.</p>
                    <Link className="button button--primary" to="/candidate">Return to dashboard</Link>
                </section>
            ) : (
                <>
                    <section className="session-banner">
                        <div>
                            <span className="eyebrow eyebrow--light">SESSION ID · {session.id}</span>
                            <h2>
                                {session.status === 'SUBMITTED'
                                    ? 'Session submitted'
                                    : session.status === 'PAUSED'
                                        ? 'Session paused'
                                        : 'Session in progress'}
                            </h2>
                            <p>
                                {session.status === 'SUBMITTED'
                                    ? 'The session status was saved. This API does not collect exam answers.'
                                    : session.status === 'PAUSED'
                                        ? 'Monitoring is stopped while the session is paused.'
                                        : 'Keep this page open while the session is in progress.'}
                            </p>
                        </div>
                        <StatusBadge status={session.status} />
                    </section>

                    <div className="session-grid">
                        <section className="surface-card session-detail-card">
                            <div className="card-heading">
                                <div><span className="eyebrow">SESSION DETAILS</span><h2>Session status</h2></div>
                                <span className="card-icon" aria-hidden="true">⌁</span>
                            </div>
                            <dl className="detail-list">
                                <div><dt>Candidate</dt><dd>Account #{session.candidate_id}</dd></div>
                                <div><dt>Started</dt><dd>{formatDateTime(session.start_time)}</dd></div>
                                <div><dt>Submitted</dt><dd>{formatDateTime(session.end_time)}</dd></div>
                                <div><dt>Current status</dt><dd><StatusBadge status={session.status} /></dd></div>
                            </dl>
                            {session.status !== 'SUBMITTED' && (
                                <div className="session-controls">
                                    {session.status === 'IN_PROGRESS' && (
                                        <LoadingButton
                                            className="button button--outline"
                                            type="button"
                                            onClick={() => handleAction('pause')}
                                            loading={pendingAction === 'pause'}
                                            disabled={Boolean(pendingAction)}
                                        >
                                            Pause session
                                        </LoadingButton>
                                    )}
                                    {session.status === 'PAUSED' && (
                                        <LoadingButton
                                            className="button button--primary"
                                            type="button"
                                            onClick={() => handleAction('resume')}
                                            loading={pendingAction === 'resume'}
                                            disabled={Boolean(pendingAction)}
                                        >
                                            Resume session
                                        </LoadingButton>
                                    )}
                                    {!confirmSubmit ? (
                                        <button
                                            className="button button--danger-quiet"
                                            type="button"
                                            onClick={() => setConfirmSubmit(true)}
                                            disabled={Boolean(pendingAction)}
                                        >
                                            Submit session
                                        </button>
                                    ) : (
                                        <div className="submit-confirm">
                                            <p>Submit this session? This changes its status to submitted.</p>
                                            <button
                                                className="button button--danger"
                                                type="button"
                                                onClick={() => handleAction('submit')}
                                                disabled={Boolean(pendingAction)}
                                            >
                                                {pendingAction === 'submit' ? 'Submitting…' : 'Confirm submission'}
                                            </button>
                                            <button
                                                className="button button--text"
                                                type="button"
                                                onClick={() => setConfirmSubmit(false)}
                                                disabled={Boolean(pendingAction)}
                                            >
                                                Keep session open
                                            </button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </section>

                        <section className="surface-card session-monitor-card">
                            <div className="card-heading">
                                <div><span className="eyebrow">MONITORING</span><h2>Camera and focus checks</h2></div>
                                <span className={`monitoring-indicator${session.status === 'IN_PROGRESS' ? ' is-live' : ''}`}>
                                    <span />{session.status === 'IN_PROGRESS'
                                        ? 'Active'
                                        : session.status === 'PAUSED'
                                            ? 'Paused'
                                            : 'Stopped'}
                                </span>
                            </div>
                            {session.status === 'IN_PROGRESS' ? (
                                <Suspense fallback={<div className="loading-line"><span className="spinner spinner--dark" /> Loading monitoring tools…</div>}>
                                    <FacePresenceMonitor sessionId={session.id} />
                                </Suspense>
                            ) : (
                                <div className="monitoring-paused">
                                    <span className="monitoring-paused__icon">Ⅱ</span>
                                    <p>Camera checks stop while the session is paused or submitted.</p>
                                </div>
                            )}
                            <p className="monitoring-privacy">
                                Video is processed in your browser and is not sent to the API. Supported event types are sent.
                            </p>
                        </section>
                    </div>

                    <div className="session-bottom-note">
                        <span className="session-bottom-note__icon" aria-hidden="true">i</span>
                        <p>
                            This version records session status and monitoring events. The API
                            does not provide exam questions or collect answers.
                        </p>
                        <Link className="subtle-link" to="/candidate">Dashboard</Link>
                    </div>
                </>
            )}
        </PortalLayout>
    );
}
