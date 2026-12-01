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
            description="Start a monitored session or check one you started in this browser."
        >
            {error && <Alert>{error}</Alert>}
            <section className="welcome-strip">
                <div className="welcome-strip__copy">
                    <span className="eyebrow">CANDIDATE DASHBOARD</span>
                    <h2>Start a session or check your current session.</h2>
                    <p>
                        Your account is linked to each session. The status shown here comes from the API.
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
                            <h2>{session ? `Session #${session.id}` : 'No session started in this browser'}</h2>
                        </div>
                        {session && <StatusBadge status={session.status} />}
                    </div>
                    {loading ? (
                        <div className="loading-line"><span className="spinner spinner--dark" /> Checking your session…</div>
                    ) : session ? (
                        <>
                            <div className="session-meta">
                                <div><span>Started</span><strong>{formatDateTime(session.start_time)}</strong></div>
                                <div><span>Candidate ID</span><strong>{session.candidate_id}</strong></div>
                            </div>
                            <Link
                                className="button button--primary"
                                to={`/candidate/session/${session.id}`}
                            >
                                Open session <span aria-hidden="true">→</span>
                            </Link>
                        </>
                    ) : (
                        <>
                            <p className="card-copy">
                                Start a monitored session. The API does not provide exam questions
                                or a session history list.
                            </p>
                            <Link className="button button--primary" to="/candidate/instructions">
                                Prepare a session <span aria-hidden="true">→</span>
                            </Link>
                        </>
                    )}
                </section>

                <section className="surface-card profile-unavailable-card">
                    <div className="card-heading">
                        <div>
                            <span className="eyebrow">ACCOUNT</span>
                            <h2>                            Candidate account</h2>
                        </div>
                        <span className="card-icon" aria-hidden="true">ID</span>
                    </div>
                    <p className="card-copy">
                        The API does not provide candidate profile details or registration photos.
                        Session actions are linked to your signed-in candidate account.
                    </p>
                    <div className="api-support-note">
                        <span className="api-support-note__dot" />
                        Signed-in candidate account
                    </div>
                </section>
            </div>

            <section className="surface-card checklist-card">
                <div className="card-heading">
                    <div>
                        <span className="eyebrow">BEFORE YOU BEGIN</span>
                        <h2>Before you start</h2>
                    </div>
                    <Link to="/candidate/instructions" className="subtle-link">View instructions →</Link>
                </div>
                <div className="checklist-grid">
                    <div className="checklist-item"><span>01</span><p>Use a supported browser and allow camera access.</p></div>
                    <div className="checklist-item"><span>02</span><p>Keep this tab open while your session is in progress.</p></div>
                    <div className="checklist-item"><span>03</span><p>The score is a review aid, not proof of misconduct.</p></div>
                </div>
            </section>
            <p className="dashboard-disclaimer">
                The API does not provide a session history list. This dashboard can reopen only a
                session started in this browser.
            </p>
        </PortalLayout>
    );
}
