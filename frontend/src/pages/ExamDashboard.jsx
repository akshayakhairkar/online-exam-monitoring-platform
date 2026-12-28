import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getSession } from '../api/examGuardApi';
import Alert from '../components/Alert';
import PortalLayout from '../components/PortalLayout';
import StatusBadge from '../components/StatusBadge';
import { getApiErrorMessage } from '../utils/apiError';
import formatDateTime from '../utils/formatDateTime';

const SESSION_STORAGE_KEY = 'examguard:last-session-id';

export default function ExamDashboard() {
    const [savedSessionId, setSavedSessionId] = useState(
        () => sessionStorage.getItem(SESSION_STORAGE_KEY) || '',
    );
    const [session, setSession] = useState(null);
    const [loadedSessionId, setLoadedSessionId] = useState('');
    const [error, setError] = useState('');
    const loading = Boolean(savedSessionId) && loadedSessionId !== savedSessionId;
    const canContinueSession = session && ['IN_PROGRESS', 'PAUSED'].includes(session.status);
    const canStartNewSession = session && ['SUBMITTED', 'DISQUALIFIED'].includes(session.status);

    useEffect(() => {
        if (!savedSessionId) return undefined;

        let mounted = true;
        getSession(savedSessionId)
            .then(({ data }) => {
                if (mounted) {
                    setSession(data);
                    setLoadedSessionId(savedSessionId);
                }
            })
            .catch((requestError) => {
                if (!mounted) return;
                if (requestError.response?.status === 404) {
                    sessionStorage.removeItem(SESSION_STORAGE_KEY);
                    setSavedSessionId('');
                    setLoadedSessionId(savedSessionId);
                    return;
                }
                setError(getApiErrorMessage(requestError, 'Could not load the saved session.'));
                setLoadedSessionId(savedSessionId);
            });

        return () => { mounted = false; };
    }, [savedSessionId]);

    return (
        <PortalLayout
            area="candidate"
            title="Candidate dashboard"
            description="Check your current session or prepare to start a new one."
        >
            {error && <Alert>{error}</Alert>}
            <section className="welcome-strip">
                <div className="welcome-strip__copy">
                    <span className="eyebrow">CANDIDATE DASHBOARD</span>
                    <h2>Welcome to ExamGuard.</h2>
                    <p>
                        Review your current session or complete the preparation steps before starting.
                    </p>
                </div>
                <div className="welcome-strip__art" aria-hidden="true">
                    <span className="welcome-strip__ring" />
                    <span className="welcome-strip__check">✓</span>
                </div>
            </section>

            <div className="dashboard-grid">
                <section className="surface-card current-session-card">
                    <div className="card-heading">
                        <div>
                            <span className="eyebrow">SESSION STATUS</span>
                            <h2>
                                {session
                                    ? `Session #${session.id}`
                                    : savedSessionId
                                        ? 'Saved session'
                                        : 'No current session'}
                            </h2>
                        </div>
                        {session && <StatusBadge status={session.status} />}
                    </div>
                    {loading ? (
                        <div className="loading-line"><span className="spinner spinner--dark" /> Checking your session…</div>
                    ) : session ? (
                        <>
                            <div className="session-meta">
                                <div>
                                    <span>Started</span>
                                    <strong>{formatDateTime(session.start_time)}</strong>
                                </div>
                                {session.candidate_id !== null && session.candidate_id !== undefined && (
                                    <div>
                                        <span>Candidate ID</span>
                                        <strong>{session.candidate_id}</strong>
                                    </div>
                                )}
                            </div>
                            <div className="session-controls">
                                {canContinueSession && (
                                    <Link
                                        className="button button--primary"
                                        to={`/candidate/session/${session.id}`}
                                    >
                                        Continue Session <span aria-hidden="true">→</span>
                                    </Link>
                                )}
                                {canStartNewSession && (
                                    <Link className="button button--primary" to="/candidate/instructions">
                                        Start New Session <span aria-hidden="true">→</span>
                                    </Link>
                                )}
                                {!canContinueSession && !canStartNewSession && (
                                    <p className="card-copy session-action-unavailable">
                                        This session status cannot be continued from the dashboard.
                                    </p>
                                )}
                            </div>
                        </>
                    ) : savedSessionId ? (
                        <p className="card-copy">
                            The saved session could not be checked. Refresh the page before starting another session.
                        </p>
                    ) : (
                        <>
                            <p className="card-copy">
                                No session has been started in this browser. Review the preparation instructions
                                before beginning.
                            </p>
                            <Link className="button button--primary" to="/candidate/instructions">
                                Start New Session <span aria-hidden="true">→</span>
                            </Link>
                        </>
                    )}
                </section>

                <section className="surface-card candidate-guidelines-card">
                    <div className="card-heading">
                        <div>
                            <span className="eyebrow">CAMERA AND EXAM</span>
                            <h2>Helpful guidelines</h2>
                        </div>
                        <span className="card-icon" aria-hidden="true">i</span>
                    </div>
                    <ul className="dashboard-guideline-list">
                        <li>
                            <span aria-hidden="true">01</span>
                            <p>Allow camera access and check the preview and face detection before starting.</p>
                        </li>
                        <li>
                            <span aria-hidden="true">02</span>
                            <p>Video is processed in your browser and is not sent to the API.</p>
                        </li>
                        <li>
                            <span aria-hidden="true">03</span>
                            <p>Keep the session page in view. Switching tabs may be recorded as a focus event.</p>
                        </li>
                    </ul>
                </section>
            </div>

            <section className="surface-card checklist-card">
                <div className="card-heading">
                    <div>
                        <span className="eyebrow">PREPARATION</span>
                        <h2>Preparation instructions</h2>
                    </div>
                    <Link to="/candidate/instructions" className="subtle-link">Review instructions →</Link>
                </div>
                <div className="checklist-grid">
                    <div className="checklist-item"><span>01</span><p>Read the examination instructions and acknowledge them.</p></div>
                    <div className="checklist-item"><span>02</span><p>Complete the camera, face detection, and connectivity checks.</p></div>
                    <div className="checklist-item"><span>03</span><p>Use Pause to stop camera checks temporarily, then resume when ready.</p></div>
                </div>
            </section>
            <p className="dashboard-disclaimer">
                The API does not provide a session history list. This dashboard can check only a
                session started in this browser.
            </p>
        </PortalLayout>
    );
}
