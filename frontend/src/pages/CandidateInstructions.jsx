import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { startSession } from '../api/examGuardApi';
import Alert from '../components/Alert';
import LoadingButton from '../components/LoadingButton';
import PortalLayout from '../components/PortalLayout';
import { getApiErrorMessage } from '../utils/apiError';

const SESSION_STORAGE_KEY = 'examguard:last-session-id';

export default function CandidateInstructions() {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const navigate = useNavigate();

    async function handleStart() {
        setLoading(true);
        setError('');
        try {
            const { data } = await startSession();
            sessionStorage.setItem(SESSION_STORAGE_KEY, String(data.id));
            navigate(`/candidate/session/${data.id}`);
        } catch (requestError) {
            setError(getApiErrorMessage(requestError, 'Could not start a session.'));
        } finally {
            setLoading(false);
        }
    }

    return (
        <PortalLayout
            area="candidate"
            title="Prepare for your session"
            description="Read these details before starting a session."
        >
            {error && <Alert>{error}</Alert>}
            <div className="instructions-layout">
                <section className="surface-card instructions-main">
                    <span className="eyebrow">BEFORE YOU START</span>
                    <h2>Check these items before starting.</h2>
                    <div className="instruction-list">
                        <article className="instruction-item">
                            <span className="instruction-item__number">01</span>
                            <div><h3>Choose a quiet space</h3><p>Close other tabs and keep this session page in view.</p></div>
                        </article>
                        <article className="instruction-item">
                            <span className="instruction-item__number">02</span>
                            <div><h3>Allow camera access</h3><p>Face-presence checks run locally in your browser. Video frames are not sent to the API.</p></div>
                        </article>
                        <article className="instruction-item">
                            <span className="instruction-item__number">03</span>
                            <div><h3>Keep your connection available</h3><p>The API records session status and supported monitoring events.</p></div>
                        </article>
                        <article className="instruction-item">
                            <span className="instruction-item__number">04</span>
                            <div><h3>What this version supports</h3><p>The API tracks session status. It does not provide exam questions or collect answers.</p></div>
                        </article>
                    </div>
                    <div className="instructions-actions">
                        <Link className="button button--outline" to="/candidate">Back to dashboard</Link>
                        <LoadingButton
                            className="button button--primary"
                            type="button"
                            onClick={handleStart}
                            loading={loading}
                        >
                            Start session <span aria-hidden="true">→</span>
                        </LoadingButton>
                    </div>
                </section>
                <aside className="surface-card instructions-note">
                    <div className="note-icon" aria-hidden="true">i</div>
                    <h3>What monitoring records</h3>
                    <p>
                        The app records tab focus, camera availability, and face presence.
                        Administrators can review these events. The score is a guide, not proof
                        of misconduct.
                    </p>
                    <div className="note-divider" />
                    <span className="eyebrow">ACCOUNT ACCESS</span>
                    <p className="small-copy">Only your signed-in candidate account can manage this session.</p>
                </aside>
            </div>
        </PortalLayout>
    );
}
