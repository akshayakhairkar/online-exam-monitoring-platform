import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { getSession, recordMonitoringEvent, updateSession } from '../api/examGuardApi';
import Alert from '../components/Alert';
import BrandMark from '../components/BrandMark';
import LoadingButton from '../components/LoadingButton';
import PortalLayout from '../components/PortalLayout';
import StatusBadge from '../components/StatusBadge';
import aiDemoQuestions from '../data/aiDemoQuestions';
import { getApiErrorMessage } from '../utils/apiError';
import formatDateTime from '../utils/formatDateTime';

const SESSION_STORAGE_KEY = 'examguard:last-session-id';
const MONITORING_WARNING_MESSAGES = {
    FACE_MISSING: 'Face not detected. Please sit properly in front of the camera so your face is clearly visible.',
    CAMERA_UNAVAILABLE: 'Camera connection lost. Please check your camera connection and allow camera access.',
    TAB_HIDDEN: 'You switched away from the examination tab. Please return to your exam and keep it open.',
    WINDOW_BLUR: 'The examination window is no longer active. Please return to the exam window.',
};
const FacePresenceMonitor = lazy(() => import('./components/FacePresenceMonitor'));

export default function CandidateSession() {
    const { sessionId } = useParams();
    const navigate = useNavigate();
    const [sessionRecord, setSessionRecord] = useState(null);
    const [loadedSessionId, setLoadedSessionId] = useState('');
    const [pendingAction, setPendingAction] = useState('');
    const [error, setError] = useState('');
    const [monitoringWarning, setMonitoringWarning] = useState(null);
    const [cameraPreviewMinimized, setCameraPreviewMinimized] = useState(false);
    const [showSubmitConfirmation, setShowSubmitConfirmation] = useState(false);
    const [answers, setAnswers] = useState({});
    const submissionInProgress = useRef(false);
    const submitTriggerRef = useRef(null);
    const continueExamButtonRef = useRef(null);
    const submitDialogWasOpen = useRef(false);
    const session = sessionRecord?.id === sessionId ? sessionRecord.data : null;
    const loading = loadedSessionId !== sessionId;
    const answeredQuestionCount = aiDemoQuestions.filter((_, index) => answers[index] !== undefined).length;
    const unansweredQuestionCount = aiDemoQuestions.length - answeredQuestionCount;

    function navigateToSubmissionSuccess(data) {
        navigate(`/candidate/session/${sessionId}/submitted`, {
            replace: true,
            state: {
                submissionConfirmed: true,
                sessionId: data?.id ?? sessionId,
                submittedAt: data?.end_time,
            },
        });
    }

    const handleMonitoringWarningChange = useCallback((eventType, isActive) => {
        const message = MONITORING_WARNING_MESSAGES[eventType];
        if (!message) return;

        setMonitoringWarning((current) => {
            if (isActive) {
                if (current?.eventType === eventType) return current;
                return { eventType, message };
            }
            return current?.eventType === eventType ? null : current;
        });
    }, []);

    const handleMonitoringEventRecorded = useCallback((eventData) => {
        if (eventData?.session_status !== 'DISQUALIFIED') return;
        setShowSubmitConfirmation(false);
        setSessionRecord((current) => {
            if (
                current?.id !== sessionId
                || current.data.status === 'DISQUALIFIED'
                || current.data.status === 'SUBMITTED'
            ) {
                return current;
            }
            return {
                ...current,
                data: {
                    ...current.data,
                    status: 'DISQUALIFIED',
                },
            };
        });
    }, [sessionId]);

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
        if (showSubmitConfirmation) {
            submitDialogWasOpen.current = true;
            continueExamButtonRef.current?.focus();
            return;
        }

        if (submitDialogWasOpen.current) {
            submitDialogWasOpen.current = false;
            submitTriggerRef.current?.focus();
        }
    }, [showSubmitConfirmation]);

    useEffect(() => {
        if (!session || session.status !== 'IN_PROGRESS') return undefined;

        let focusLossReported = false;
        let blurTimeoutId;

        async function reportFocusLoss(eventType) {
            if (focusLossReported) return;
            focusLossReported = true;
            handleMonitoringWarningChange(eventType, true);
            try {
                const { data } = await recordMonitoringEvent(session.id, eventType);
                handleMonitoringEventRecorded(data);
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
    }, [handleMonitoringEventRecorded, handleMonitoringWarningChange, session]);

    async function handleAction(action) {
        setPendingAction(action);
        setError('');
        try {
            const { data } = await updateSession(sessionId, action);
            setSessionRecord({ id: sessionId, data });
        } catch (requestError) {
            setError(getApiErrorMessage(requestError, `Could not ${action} this session.`));
        } finally {
            setPendingAction('');
        }
    }

    async function handleSubmitExam() {
        if (submissionInProgress.current) return;
        if (session.status === 'DISQUALIFIED') {
            setShowSubmitConfirmation(false);
            return;
        }

        if (
            session.status === 'IN_PROGRESS'
            && Object.keys(answers).length !== aiDemoQuestions.length
        ) {
            setError(`Answer all ${aiDemoQuestions.length} questions before submitting.`);
            setShowSubmitConfirmation(false);
            return;
        }

        submissionInProgress.current = true;
        setPendingAction('submit');
        setError('');
        try {
            const { data } = await updateSession(sessionId, 'submit');
            navigateToSubmissionSuccess(data);
        } catch (requestError) {
            const fallbackMessage = session.status === 'PAUSED'
                ? 'Could not submit this session.'
                : 'Could not submit this exam.';
            setError(getApiErrorMessage(requestError, fallbackMessage));
        } finally {
            submissionInProgress.current = false;
            setPendingAction('');
            setShowSubmitConfirmation(false);
        }
    }

    return (
        <PortalLayout
            area="candidate"
            title="Active examination"
            examMode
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
                    <section
                        className={`session-banner session-banner--${session.status.toLowerCase().replace('_', '-')}`}
                        aria-labelledby="session-summary-heading"
                    >
                        <div className="session-banner__topline">
                            <BrandMark light={session.status === 'IN_PROGRESS'} />
                            <div className="session-banner__session-id">
                                <span>SESSION ID</span>
                                <strong>{session.id}</strong>
                            </div>
                            <div
                                className="session-banner__status"
                                role="status"
                                aria-label={`Session status: ${session.status}`}
                            >
                                <StatusBadge status={session.status} />
                            </div>
                        </div>
                        <div className="session-banner__summary">
                            <h1 id="session-summary-heading">
                                {session.status === 'IN_PROGRESS'
                                    ? 'AI fundamentals demo'
                                    : session.status === 'SUBMITTED'
                                    ? 'Session submitted'
                                    : session.status === 'DISQUALIFIED'
                                        ? 'Session disqualified'
                                        : session.status === 'PAUSED'
                                            ? 'Session paused'
                                            : 'Session in progress'}
                            </h1>
                            <p>
                                {session.status === 'SUBMITTED'
                                    ? 'The session status was saved. This API does not collect exam answers.'
                                    : session.status === 'DISQUALIFIED'
                                        ? 'This session is disqualified. Monitoring has stopped.'
                                        : session.status === 'PAUSED'
                                            ? 'Monitoring is stopped while the session is paused.'
                                            : 'Keep this page open while the session is in progress.'}
                            </p>
                        </div>
                    </section>

                    <div className="exam-workspace">
                        <div className="exam-workspace__main">
                            {monitoringWarning && ['IN_PROGRESS', 'DISQUALIFIED'].includes(session.status) && (
                                <div
                                    className={`monitoring-warning${monitoringWarning.eventType === 'CAMERA_UNAVAILABLE'
                                        ? ' monitoring-warning--camera'
                                        : ''}`}
                                    role="alert"
                                >
                                    <span className="monitoring-warning__icon" aria-hidden="true">!</span>
                                    <p className="monitoring-warning__message">{monitoringWarning.message}</p>
                                    <button
                                        className="monitoring-warning__dismiss"
                                        type="button"
                                        onClick={() => setMonitoringWarning(null)}
                                        aria-label="Dismiss monitoring warning"
                                    >
                                        ×
                                    </button>
                                </div>
                            )}
                            <section className="surface-card demo-quiz exam-workspace__questions">
                                <div className="card-heading">
                                    <div>
                                        <span className="eyebrow">EXAM QUESTIONS</span>
                                        <h2>Questions</h2>
                                        <p className="demo-quiz__intro">
                                            Answer five multiple-choice questions. Your answers and score stay in this page;
                                            the backend only receives the session submission.
                                        </p>
                                    </div>
                                </div>

                                {session.status === 'IN_PROGRESS' ? (
                                    <>
                                        <p className="demo-quiz__progress">
                                            Answered {Object.keys(answers).length} of {aiDemoQuestions.length}
                                        </p>
                                        <div className="demo-quiz__questions">
                                            {aiDemoQuestions.map((question, questionIndex) => (
                                                <fieldset className="demo-quiz__question" key={question.question}>
                                                    <legend>{questionIndex + 1}. {question.question}</legend>
                                                    <div className="demo-quiz__options">
                                                        {question.options.map((option, optionIndex) => (
                                                            <label className="demo-quiz__option" key={option}>
                                                                <input
                                                                    type="radio"
                                                                    name={`question-${questionIndex}`}
                                                                    value={optionIndex}
                                                                    checked={answers[questionIndex] === optionIndex}
                                                                    onChange={() => setAnswers((current) => ({
                                                                        ...current,
                                                                        [questionIndex]: optionIndex,
                                                                    }))}
                                                                />
                                                                <span>{option}</span>
                                                            </label>
                                                        ))}
                                                    </div>
                                                </fieldset>
                                            ))}
                                        </div>
                                        <button
                                            ref={submitTriggerRef}
                                            className="button button--danger session-submit-button"
                                            type="button"
                                            onClick={() => {
                                                setError('');
                                                setShowSubmitConfirmation(true);
                                            }}
                                            disabled={Boolean(pendingAction)}
                                        >
                                            Submit Exam
                                        </button>
                                    </>
                                ) : (
                                    <p className="demo-quiz__notice">
                                        {session.status === 'PAUSED'
                                            ? 'Resume the session to answer the questions.'
                                            : session.status === 'DISQUALIFIED'
                                                ? 'The session ended before quiz submission. The demo questions are unavailable.'
                                                : 'This session is already submitted. Quiz answers and results are not stored by the backend.'}
                                    </p>
                                )}
                            </section>
                        </div>

                        <div className="exam-workspace__sidebar">
                            <section className={`surface-card session-monitor-card${cameraPreviewMinimized ? ' session-monitor-card--minimized' : ''}`}>
                                <div className="card-heading">
                                    <div><span className="eyebrow">MONITORING</span><h2>Camera and face checks</h2></div>
                                    <div className="session-monitor-card__actions">
                                        <span
                                            className={`monitoring-indicator${session.status === 'IN_PROGRESS' ? ' is-live' : ''}`}
                                            role="status"
                                            aria-label={`Monitoring ${session.status === 'IN_PROGRESS'
                                                ? 'active'
                                                : session.status === 'PAUSED'
                                                    ? 'paused'
                                                    : 'stopped'}`}
                                        >
                                            <span />{session.status === 'IN_PROGRESS'
                                                ? 'Active'
                                                : session.status === 'PAUSED'
                                                    ? 'Paused'
                                                    : 'Stopped'}
                                        </span>
                                        {session.status === 'IN_PROGRESS' && (
                                            <button
                                                className="button button--outline button--small camera-preview-toggle"
                                                type="button"
                                                aria-expanded={!cameraPreviewMinimized}
                                                onClick={() => setCameraPreviewMinimized((minimized) => !minimized)}
                                            >
                                                {cameraPreviewMinimized ? 'Show preview' : 'Minimize preview'}
                                            </button>
                                        )}
                                    </div>
                                </div>
                                {session.status === 'IN_PROGRESS' ? (
                                    <Suspense fallback={<div className="loading-line"><span className="spinner spinner--dark" /> Loading monitoring tools…</div>}>
                                        <FacePresenceMonitor
                                            sessionId={session.id}
                                            onEventRecorded={handleMonitoringEventRecorded}
                                            onMonitoringWarningChange={handleMonitoringWarningChange}
                                        />
                                    </Suspense>
                                ) : (
                                    <div
                                        className={`monitoring-paused monitoring-paused--${session.status.toLowerCase()}`}
                                        role="status"
                                        aria-live="polite"
                                    >
                                        <span className="monitoring-paused__icon" aria-hidden="true">
                                            {session.status === 'PAUSED'
                                                ? 'Ⅱ'
                                                : session.status === 'SUBMITTED'
                                                    ? '✓'
                                                    : '!'}
                                        </span>
                                        <strong>
                                            {session.status === 'PAUSED' ? 'Monitoring is paused' : 'Monitoring has stopped'}
                                        </strong>
                                        <p>
                                            {session.status === 'DISQUALIFIED'
                                                ? 'Monitoring stopped because the session was disqualified.'
                                                : session.status === 'PAUSED'
                                                    ? 'Camera checks stop while the session is paused.'
                                                    : 'Camera checks stop after the session is submitted.'}
                                        </p>
                                    </div>
                                )}
                                <p className="monitoring-privacy">
                                    Video is processed in your browser and is not sent to the API. Supported monitoring events are recorded.
                                </p>
                            </section>

                            <section className="surface-card session-detail-card">
                                <div className="card-heading">
                                    <div><span className="eyebrow">SESSION DETAILS</span><h2>Session status</h2></div>
                                    <span className="card-icon" aria-hidden="true">⌁</span>
                                </div>
                                <dl className="detail-list">
                                    <div><dt>Candidate</dt><dd>Account #{session.candidate_id}</dd></div>
                                    <div><dt>Started</dt><dd>{formatDateTime(session.start_time)}</dd></div>
                                    <div><dt>Ended</dt><dd>{formatDateTime(session.end_time)}</dd></div>
                                    <div><dt>Current status</dt><dd><StatusBadge status={session.status} /></dd></div>
                                </dl>
                                {session.status !== 'SUBMITTED' && session.status !== 'DISQUALIFIED' && (
                                    <div className="session-actions">
                                        <span className="eyebrow">SESSION ACTIONS</span>
                                        <div className="session-controls" role="group" aria-label="Session actions">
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
                                            {session.status === 'PAUSED' && (
                                                <button
                                                    ref={submitTriggerRef}
                                                    className="button button--danger-quiet"
                                                    type="button"
                                                    onClick={() => {
                                                        setError('');
                                                        setShowSubmitConfirmation(true);
                                                    }}
                                                    disabled={Boolean(pendingAction)}
                                                >
                                                    Submit Exam
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                )}
                            </section>
                        </div>
                    </div>

                    {showSubmitConfirmation && session.status !== 'DISQUALIFIED' && (
                        <div className="submission-dialog-backdrop">
                            <section
                                className="submission-dialog"
                                role="dialog"
                                aria-modal="true"
                                aria-labelledby="submission-dialog-title"
                                aria-describedby="submission-dialog-description"
                                onKeyDown={(event) => {
                                    if (event.key === 'Escape') {
                                        event.preventDefault();
                                        if (!pendingAction) setShowSubmitConfirmation(false);
                                        return;
                                    }

                                    if (event.key !== 'Tab') return;
                                    const focusableButtons = event.currentTarget.querySelectorAll('button:not(:disabled)');
                                    if (focusableButtons.length === 0) return;

                                    const firstButton = focusableButtons[0];
                                    const lastButton = focusableButtons[focusableButtons.length - 1];
                                    if (event.shiftKey && document.activeElement === firstButton) {
                                        event.preventDefault();
                                        lastButton.focus();
                                    } else if (!event.shiftKey && document.activeElement === lastButton) {
                                        event.preventDefault();
                                        firstButton.focus();
                                    }
                                }}
                            >
                                <h2 id="submission-dialog-title">
                                    Submit your examination?
                                </h2>
                                <p id="submission-dialog-description">
                                    Please review your answers before submitting.
                                </p>
                                <dl className="submission-dialog__answer-counts" aria-label="Answer summary">
                                    <div>
                                        <dt>Questions answered</dt>
                                        <dd>{answeredQuestionCount}</dd>
                                    </div>
                                    <div>
                                        <dt>Questions unanswered</dt>
                                        <dd>{unansweredQuestionCount}</dd>
                                    </div>
                                </dl>
                                <div className="submission-dialog__actions">
                                    <button
                                        ref={continueExamButtonRef}
                                        className="button button--outline"
                                        type="button"
                                        onClick={() => setShowSubmitConfirmation(false)}
                                        disabled={Boolean(pendingAction)}
                                    >
                                        Continue Exam
                                    </button>
                                    <LoadingButton
                                        className="button button--danger"
                                        type="button"
                                        onClick={handleSubmitExam}
                                        loading={pendingAction === 'submit'}
                                        disabled={Boolean(pendingAction)}
                                    >
                                        Submit Exam
                                    </LoadingButton>
                                </div>
                            </section>
                        </div>
                    )}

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
