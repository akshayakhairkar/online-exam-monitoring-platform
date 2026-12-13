import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { startSession } from '../api/examGuardApi';
import Alert from '../components/Alert';
import LoadingButton from '../components/LoadingButton';
import PortalLayout from '../components/PortalLayout';
import { getApiErrorMessage } from '../utils/apiError';

const SESSION_STORAGE_KEY = 'examguard:last-session-id';
const FacePresenceMonitor = lazy(() => import('./components/FacePresenceMonitor'));

export default function CandidateInstructions() {
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [cameraCheckStarted, setCameraCheckStarted] = useState(false);
    const [cameraReadiness, setCameraReadiness] = useState({
        cameraReady: false,
        previewReady: false,
        faceDetected: false,
        cameraStatus: 'Starting camera…',
        errorMessage: '',
    });
    const [isOnline, setIsOnline] = useState(() => navigator.onLine);
    const [instructionsAcknowledged, setInstructionsAcknowledged] = useState(false);
    const navigate = useNavigate();

    useEffect(() => {
        function handleOnline() {
            setIsOnline(true);
        }

        function handleOffline() {
            setIsOnline(false);
        }

        window.addEventListener('online', handleOnline);
        window.addEventListener('offline', handleOffline);
        return () => {
            window.removeEventListener('online', handleOnline);
            window.removeEventListener('offline', handleOffline);
        };
    }, []);

    const handleCameraReadinessChange = useCallback((readiness) => {
        setCameraReadiness(readiness);
    }, []);

    const cameraCheckFailed = Boolean(cameraReadiness.errorMessage)
        || cameraReadiness.cameraStatus === 'Camera unavailable'
        || cameraReadiness.cameraStatus === 'Face detection unavailable';
    const cameraStatus = cameraReadiness.cameraReady
        ? 'Ready'
        : cameraCheckFailed
            ? 'Action required'
            : 'Not checked';
    const previewFailed = cameraCheckFailed
        || (cameraReadiness.cameraReady
            && cameraReadiness.cameraStatus !== 'Starting camera…'
            && !cameraReadiness.previewReady);
    const previewStatus = cameraReadiness.previewReady
        ? 'Ready'
        : previewFailed
            ? 'Action required'
            : 'Not checked';
    const faceCheckStarted = cameraCheckStarted
        && cameraReadiness.cameraStatus !== 'Starting camera…';
    const faceStatus = cameraReadiness.faceDetected
        ? 'Ready'
        : faceCheckStarted
            ? 'Action required'
            : 'Not checked';
    const connectivityStatus = isOnline ? 'Ready' : 'Action required';
    const acknowledgementStatus = instructionsAcknowledged ? 'Ready' : 'Action required';
    const canStartSession = cameraReadiness.cameraReady
        && cameraReadiness.previewReady
        && cameraReadiness.faceDetected
        && isOnline
        && instructionsAcknowledged;

    async function handleStart() {
        if (!canStartSession || loading) return;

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
            description="Review the instructions and complete the readiness checks before starting."
        >
            {error && <Alert>{error}</Alert>}
            <div className="instructions-layout">
                <section className="surface-card instructions-main">
                    <span className="eyebrow">BEFORE YOU START</span>
                    <h2>Examination instructions</h2>
                    <div className="instruction-list">
                        <article className="instruction-item">
                            <span className="instruction-item__number">01</span>
                            <div>
                                <h3>Before starting the examination</h3>
                                <p>Choose a quiet space and complete the readiness checks below before you start.</p>
                            </div>
                        </article>
                        <article className="instruction-item">
                            <span className="instruction-item__number">02</span>
                            <div>
                                <h3>Camera and face detection requirements</h3>
                                <p>
                                    Allow camera access. The app checks the live preview and uses MediaPipe to look for a face.
                                    Video is processed in your browser and is not sent to the API.
                                </p>
                            </div>
                        </article>
                        <article className="instruction-item">
                            <span className="instruction-item__number">03</span>
                            <div>
                                <h3>Rules during the examination</h3>
                                <p>
                                    Keep this page open. The app records supported monitoring events. An integrity score
                                    of 60 or lower ends the session automatically; the score is a review aid, not proof of misconduct.
                                </p>
                            </div>
                        </article>
                        <article className="instruction-item">
                            <span className="instruction-item__number">04</span>
                            <div>
                                <h3>What happens if the camera becomes unavailable</h3>
                                <p>
                                    During a session, the monitor shows an error and attempts to record a camera-unavailable event.
                                    Allow camera access or reconnect the camera, then choose Retry camera.
                                </p>
                            </div>
                        </article>
                        <article className="instruction-item">
                            <span className="instruction-item__number">05</span>
                            <div>
                                <h3>What happens if you change tabs</h3>
                                <p>
                                    Switching tabs or leaving the session window may be recorded as a focus event.
                                    Keep this page in view.
                                </p>
                            </div>
                        </article>
                        <article className="instruction-item">
                            <span className="instruction-item__number">06</span>
                            <div>
                                <h3>How to pause and submit the session</h3>
                                <p>
                                    Pausing stops camera checks until you resume. Submitting ends the session,
                                    and you may not be able to continue afterward.
                                </p>
                            </div>
                        </article>
                    </div>
                    <section className="readiness-checklist" aria-labelledby="readiness-heading">
                        <div className="readiness-checklist__heading">
                            <h3 id="readiness-heading">System readiness</h3>
                            <p>Complete these checks before starting your session.</p>
                        </div>
                        <ul className="readiness-checklist__items">
                            <li>
                                <div>
                                    <strong>Camera permission and availability</strong>
                                    <p>
                                        {cameraReadiness.cameraReady
                                            ? 'Camera access is granted and a camera is available.'
                                            : cameraCheckFailed
                                                ? 'Allow camera access or connect a working camera, then retry.'
                                                : 'Run the camera check and allow access when prompted.'}
                                    </p>
                                </div>
                                <span className={`readiness-status readiness-status--${cameraStatus.toLowerCase().replace(' ', '-')}`}>
                                    {cameraStatus}
                                </span>
                            </li>
                            <li>
                                <div>
                                    <strong>Camera preview</strong>
                                    <p>
                                        {cameraReadiness.previewReady
                                            ? 'A live camera preview is displaying.'
                                            : previewFailed
                                                ? 'Check that the preview shows a live image, then retry the camera check.'
                                                : 'Run the camera check to test the preview.'}
                                    </p>
                                </div>
                                <span className={`readiness-status readiness-status--${previewStatus.toLowerCase().replace(' ', '-')}`}>
                                    {previewStatus}
                                </span>
                            </li>
                            <li>
                                <div>
                                    <strong>Face detection</strong>
                                    <p>
                                        {cameraReadiness.faceDetected
                                            ? 'MediaPipe detected a face in the camera preview.'
                                            : ['Face detection unavailable', 'Face detection stopped'].includes(cameraReadiness.cameraStatus)
                                                ? 'Face detection could not start or continue. Check your connection and retry.'
                                                : faceCheckStarted
                                                    ? 'Move into the camera view and look toward the camera.'
                                                    : 'Run the camera check to test face detection.'}
                                    </p>
                                </div>
                                <span className={`readiness-status readiness-status--${faceStatus.toLowerCase().replace(' ', '-')}`}>
                                    {faceStatus}
                                </span>
                            </li>
                            <li>
                                <div>
                                    <strong>Browser connectivity</strong>
                                    <p>
                                        {isOnline
                                            ? 'Your browser reports a network connection. This does not confirm that the ExamGuard API is available.'
                                            : 'Reconnect to a network. The ExamGuard API may still be unavailable even when connected.'}
                                    </p>
                                </div>
                                <span className={`readiness-status readiness-status--${connectivityStatus.toLowerCase().replace(' ', '-')}`}>
                                    {connectivityStatus}
                                </span>
                            </li>
                            <li>
                                <div>
                                    <strong>Examination instructions</strong>
                                    <p>
                                        {instructionsAcknowledged
                                            ? 'You have acknowledged the instructions.'
                                            : 'Read the instructions and confirm that you understand them.'}
                                    </p>
                                </div>
                                <span className={`readiness-status readiness-status--${acknowledgementStatus.toLowerCase().replace(' ', '-')}`}>
                                    {acknowledgementStatus}
                                </span>
                            </li>
                        </ul>
                        <label className="readiness-acknowledgment">
                            <input
                                type="checkbox"
                                checked={instructionsAcknowledged}
                                onChange={(event) => setInstructionsAcknowledged(event.target.checked)}
                            />
                            <span>I have read and understood the examination instructions.</span>
                        </label>
                        <div className="readiness-camera">
                            {cameraCheckStarted ? (
                                <Suspense fallback={<div className="loading-line"><span className="spinner spinner--dark" /> Loading camera check…</div>}>
                                    <FacePresenceMonitor onReadinessChange={handleCameraReadinessChange} />
                                </Suspense>
                            ) : (
                                <button
                                    className="button button--outline"
                                    type="button"
                                    onClick={() => setCameraCheckStarted(true)}
                                >
                                    Check camera and face
                                </button>
                            )}
                        </div>
                        {!canStartSession && (
                            <p className="readiness-checklist__notice">
                                Complete all required checks and acknowledge the instructions to continue.
                            </p>
                        )}
                    </section>
                    <div className="instructions-actions">
                        <Link className="button button--outline" to="/candidate">Back to dashboard</Link>
                        <LoadingButton
                            className="button button--primary"
                            type="button"
                            onClick={handleStart}
                            loading={loading}
                            disabled={!canStartSession}
                        >
                            Start session <span aria-hidden="true">→</span>
                        </LoadingButton>
                    </div>
                </section>
            </div>
        </PortalLayout>
    );
}
