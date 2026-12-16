import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import API from '../api/axios';
import { useNavigate } from 'react-router-dom';
import formatDateTime from '../utils/formatDateTime';
import aiDemoQuestions from '../data/aiDemoQuestions';

const FacePresenceMonitor = lazy(() => import('./components/FacePresenceMonitor'));

export default function ExamDashboard() {
    const [sessionId, setSessionId] = useState(null);
    const [status, setStatus] = useState('');
    const [answers, setAnswers] = useState({});
    const [score, setScore] = useState(null);
    const [message, setMessage] = useState('');
    const [monitoringMessage, setMonitoringMessage] = useState('');
    const [loggingOut, setLoggingOut] = useState(false);
    const [actionPending, setActionPending] = useState(false);
    const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);
    const evidenceCaptureRef = useRef(null);
    const disqualificationHandledRef = useRef(false);
    const navigate = useNavigate();

    const registerEvidenceCapture = useCallback((capture) => {
        evidenceCaptureRef.current = capture;
    }, []);

    const handleDisqualified = useCallback(async (integrityScore, alertId) => {
        if (disqualificationHandledRef.current) return;
        disqualificationHandledRef.current = true;
        let evidenceMessage = '';
        if (alertId) {
            const captureEvidence = evidenceCaptureRef.current;
            const captureError = captureEvidence
                ? await captureEvidence(alertId)
                : 'The webcam was not available to capture a screenshot.';
            evidenceMessage = captureError
                ? ` Screenshot evidence could not be saved: ${captureError}`
                : ' Screenshot evidence was securely saved.';
        }
        setStatus('DISQUALIFIED');
        setMessage(
            `You have been disqualified because your integrity score fell to 60 or lower (${integrityScore}/100).${evidenceMessage}`
        );
    }, []);

    useEffect(() => {
        if (!localStorage.getItem('token') || localStorage.getItem('role') !== 'candidate') {
            navigate('/login', { replace: true });
        }
    }, [navigate]);

    useEffect(() => {
        if (!sessionId || status !== 'IN_PROGRESS') return;

        let focusLossReported = false;
        let blurTimeoutId = null;

        const reportFocusLoss = async (eventType) => {
            if (focusLossReported) return;
            focusLossReported = true;

            try {
                const { data } = await API.post(`/sessions/${sessionId}/events`, {
                    event_type: eventType,
                });
                if (data.session_status === 'DISQUALIFIED') {
                    await handleDisqualified(data.integrity_score, data.alert_id);
                }
                setMonitoringMessage('');
            } catch (error) {
                const detail =
                    error.response?.data?.detail ||
                    error.message ||
                    'Request failed';
                setMonitoringMessage(`Could not save monitoring event: ${detail}`);
            }
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                if (blurTimeoutId !== null) {
                    window.clearTimeout(blurTimeoutId);
                    blurTimeoutId = null;
                }
                void reportFocusLoss('TAB_HIDDEN');
            } else {
                focusLossReported = false;
            }
        };

        const handleWindowBlur = () => {
            if (blurTimeoutId !== null) {
                window.clearTimeout(blurTimeoutId);
            }
            blurTimeoutId = window.setTimeout(() => {
                blurTimeoutId = null;
                void reportFocusLoss(
                    document.visibilityState === 'hidden'
                        ? 'TAB_HIDDEN'
                        : 'WINDOW_BLUR'
                );
            }, 200);
        };

        const handleWindowFocus = () => {
            focusLossReported = false;
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        window.addEventListener('blur', handleWindowBlur);
        window.addEventListener('focus', handleWindowFocus);

        return () => {
            if (blurTimeoutId !== null) {
                window.clearTimeout(blurTimeoutId);
            }
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            window.removeEventListener('blur', handleWindowBlur);
            window.removeEventListener('focus', handleWindowFocus);
        };
    }, [handleDisqualified, sessionId, status]);

    const startExam = async () => {
        setActionPending(true);
        setMessage('');
        try {
            const res = await API.post('/sessions/start');
            disqualificationHandledRef.current = false;
            setSessionId(res.data.id);
            setStatus(res.data.status);
            setMessage(`Exam started. Session ID: ${res.data.id}`);
        } catch (err) {
            setMessage(`Could not start the exam: ${err.response?.data?.detail || err.message}`);
        } finally {
            setActionPending(false);
        }
    };

    const pauseExam = async () => {
        setActionPending(true);
        try {
            const res = await API.post(`/sessions/${sessionId}/pause`);
            setStatus(res.data.status);
            setMessage('Exam paused.');
        } catch (err) {
            setMessage(`Could not pause the exam: ${err.response?.data?.detail || err.message}`);
        } finally {
            setActionPending(false);
        }
    };

    const resumeExam = async () => {
        setActionPending(true);
        try {
            const res = await API.post(`/sessions/${sessionId}/resume`);
            setStatus(res.data.status);
            setMessage('Exam resumed.');
        } catch (err) {
            setMessage(`Could not resume the exam: ${err.response?.data?.detail || err.message}`);
        } finally {
            setActionPending(false);
        }
    };

    const submitExam = async () => {
        setActionPending(true);
        try {
            const res = await API.post(`/sessions/${sessionId}/submit`);
            const finalScore = aiDemoQuestions.reduce(
                (total, question, index) =>
                    total + (answers[index] === question.correctOption ? 1 : 0),
                0
            );
            setScore(finalScore);
            setStatus(res.data.status);
            setMessage(`Exam submitted at ${formatDateTime(res.data.end_time)}.`);
        } catch (err) {
            setMessage(`Could not submit the exam: ${err.response?.data?.detail || err.message}`);
        } finally {
            setActionPending(false);
        }
    };

    const answeredCount = Object.keys(answers).length;
    const currentQuestion = aiDemoQuestions[currentQuestionIndex];
    const isSubmitted = status === 'SUBMITTED';
    const isCurrentQuestionAnswered = answers[currentQuestionIndex] !== undefined;

    const handleLogout = async () => {
        setLoggingOut(true);
        try {
            if (sessionId && ['IN_PROGRESS', 'PAUSED'].includes(status)) {
                await API.post(`/sessions/${sessionId}/submit`);
            }
            localStorage.clear();
            window.location.href = '/login';
        } catch (error) {
            setLoggingOut(false);
            const detail =
                error.response?.data?.detail ||
                error.message ||
                'Request failed';
            setMessage(`Could not submit the exam before logout: ${detail}`);
        }
    };

    return (
        <main className="exam-page" style={styles.container}>
            <div className="exam-header" style={styles.header}>
                <h2>📝 AI Fundamentals Demo Exam</h2>
                <button
                    onClick={handleLogout}
                    disabled={loggingOut || actionPending}
                    style={styles.logoutBtn}
                >
                    {loggingOut ? 'Submitting...' : 'Logout'}
                </button>
            </div>

            <section className="exam-info" style={styles.examInfo}>
                <p>{aiDemoQuestions.length} multiple-choice questions about artificial intelligence.</p>
                <p>
                    {sessionId
                        ? 'Select one option for each question. Your result and explanations appear after submission.'
                        : 'Click Start AI Demo Exam to see the questions.'}
                </p>
            </section>

            {!sessionId ? (
                <button
                    onClick={startExam}
                    disabled={actionPending}
                    style={styles.startBtn}
                >
                    {actionPending ? 'Starting...' : 'Start AI Demo Exam'}
                </button>
            ) : (
                <>
                    <div className="status-box" style={styles.statusBox}>
                        <p><strong>Session ID:</strong> {sessionId}</p>
                        <p>
                            <strong>Status:</strong>{' '}
                            <span className={`exam-status-badge ${status.toLowerCase()}`}>
                                {status}
                            </span>
                        </p>
                        <p><strong>Questions answered:</strong> {answeredCount}/{aiDemoQuestions.length}</p>
                    </div>
                    {status === 'IN_PROGRESS' && (
                        <Suspense fallback={<p role="status">Loading face monitoring...</p>}>
                            <FacePresenceMonitor
                                sessionId={sessionId}
                                onDisqualified={handleDisqualified}
                                onEvidenceCaptureReady={registerEvidenceCapture}
                            />
                        </Suspense>
                    )}
                    <section className="question-workspace" aria-label="AI demo exam questions">
                        <div className="question-progress">
                            <div className="question-progress-heading">
                                <div>
                                    <span className="eyebrow">YOUR PROGRESS</span>
                                    <h3>Question {currentQuestionIndex + 1} of {aiDemoQuestions.length}</h3>
                                </div>
                                <span className={`answer-progress ${isCurrentQuestionAnswered ? 'answered' : ''}`}>
                                    {isCurrentQuestionAnswered ? 'Answer saved' : 'Not answered'}
                                </span>
                            </div>
                            <div
                                className="question-progress-track"
                                role="progressbar"
                                aria-label="Question navigation progress"
                                aria-valuemin={1}
                                aria-valuemax={aiDemoQuestions.length}
                                aria-valuenow={currentQuestionIndex + 1}
                            >
                                <span
                                    className="question-progress-fill"
                                    style={{
                                        width: `${((currentQuestionIndex + 1) / aiDemoQuestions.length) * 100}%`,
                                    }}
                                />
                            </div>
                            <div className="question-steps" aria-label="Jump to question">
                                {aiDemoQuestions.map((question, index) => {
                                    const isAnswered = answers[index] !== undefined;
                                    const isCorrect = isSubmitted
                                        && answers[index] === question.correctOption;
                                    const stepClass = [
                                        'question-step',
                                        index === currentQuestionIndex ? 'current' : '',
                                        isAnswered ? 'answered' : '',
                                        isSubmitted
                                            ? isCorrect
                                                ? 'correct'
                                                : isAnswered
                                                    ? 'incorrect'
                                                    : ''
                                            : '',
                                    ].filter(Boolean).join(' ');

                                    return (
                                        <button
                                            key={question.question}
                                            type="button"
                                            className={stepClass}
                                            aria-label={`Go to question ${index + 1}${isAnswered ? ', answered' : ', not answered'}`}
                                            aria-current={index === currentQuestionIndex ? 'step' : undefined}
                                            onClick={() => setCurrentQuestionIndex(index)}
                                        >
                                            {index + 1}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>

                        <div className="question-card" key={currentQuestion.question}>
                            <div className="question-card-heading">
                                <span className="question-number">
                                    QUESTION {String(currentQuestionIndex + 1).padStart(2, '0')}
                                </span>
                                <span className="question-points">1 point</span>
                            </div>
                            <fieldset
                                className="question-fieldset"
                                disabled={status !== 'IN_PROGRESS'}
                            >
                                <legend className="question-title">
                                    {currentQuestion.question}
                                </legend>
                                <div className="answer-options">
                                    {currentQuestion.options.map((option, optionIndex) => {
                                        const selectedOption = answers[currentQuestionIndex];
                                        const isCorrect = optionIndex === currentQuestion.correctOption;
                                        const isSelected = selectedOption === optionIndex;
                                        const optionClass = [
                                            'answer-option',
                                            isSelected ? 'selected' : '',
                                            isSubmitted && isCorrect ? 'correct' : '',
                                            isSubmitted && isSelected && !isCorrect ? 'incorrect' : '',
                                        ].filter(Boolean).join(' ');

                                        return (
                                            <label key={option} className={optionClass}>
                                                <input
                                                    type="radio"
                                                    name={`question-${currentQuestionIndex}`}
                                                    value={optionIndex}
                                                    checked={isSelected}
                                                    onChange={() => setAnswers((current) => ({
                                                        ...current,
                                                        [currentQuestionIndex]: optionIndex,
                                                    }))}
                                                />
                                                <span className="answer-letter">
                                                    {String.fromCharCode(65 + optionIndex)}
                                                </span>
                                                <span className="answer-text">{option}</span>
                                            </label>
                                        );
                                    })}
                                </div>
                            </fieldset>
                            {isSubmitted && (
                                <div className="answer-explanation" role="status">
                                    <strong>
                                        {answers[currentQuestionIndex] === currentQuestion.correctOption
                                            ? 'Correct answer'
                                            : answers[currentQuestionIndex] === undefined
                                                ? 'Not answered'
                                                : 'Review this answer'}
                                    </strong>
                                    <p>{currentQuestion.explanation}</p>
                                </div>
                            )}
                        </div>

                        <div className="question-navigation">
                            <button
                                type="button"
                                className="question-nav-button previous"
                                onClick={() => setCurrentQuestionIndex((index) => Math.max(0, index - 1))}
                                disabled={currentQuestionIndex === 0 || actionPending}
                            >
                                <span aria-hidden="true">←</span> Previous
                            </button>
                            <span className="question-nav-count">
                                {answeredCount} of {aiDemoQuestions.length} answered
                            </span>
                            <button
                                type="button"
                                className="question-nav-button next"
                                onClick={() => setCurrentQuestionIndex((index) => Math.min(
                                    aiDemoQuestions.length - 1,
                                    index + 1
                                ))}
                                disabled={currentQuestionIndex === aiDemoQuestions.length - 1 || actionPending}
                            >
                                Next <span aria-hidden="true">→</span>
                            </button>
                        </div>
                    </section>
                    <div className="button-row" style={styles.buttonRow}>
                        <button type="button" onClick={pauseExam} disabled={status !== 'IN_PROGRESS' || actionPending} style={styles.pauseBtn}>Pause</button>
                        <button type="button" onClick={resumeExam} disabled={status !== 'PAUSED' || actionPending} style={styles.resumeBtn}>Resume</button>
                        <button type="button" onClick={submitExam} disabled={status === 'SUBMITTED' || status === 'DISQUALIFIED' || actionPending} style={styles.submitBtn}>
                            {actionPending ? 'Saving...' : 'Submit exam'}
                        </button>
                    </div>
                    {score !== null && (
                        <section className="exam-result" role="status">
                            <span className="eyebrow">EXAM COMPLETE</span>
                            <strong>{score} / {aiDemoQuestions.length}</strong>
                            <span>
                                {Math.round((score / aiDemoQuestions.length) * 100)}% correct
                            </span>
                            <p>Use the question numbers above to review your answers and explanations.</p>
                        </section>
                    )}
                </>
            )}
            {message && <p style={styles.message}>{message}</p>}
            {monitoringMessage && <p role="alert" style={styles.message}>{monitoringMessage}</p>}
        </main>
    );
}

const styles = {
    container: { width: 'min(100% - 32px, 1180px)', maxWidth: '1180px', margin: '24px auto', padding: 'clamp(16px, 3vw, 32px)', border: '1px solid #dce3ed', borderRadius: '16px', textAlign: 'left' },
    header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' },
    examInfo: { padding: '16px', margin: '20px 0', background: '#f9fafb', borderRadius: '8px' },
    startBtn: { width: '100%', padding: '12px', backgroundColor: '#16a34a', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px' },
    statusBox: { background: '#f9fafb', padding: '15px', borderRadius: '8px', marginBottom: '20px' },
    buttonRow: { display: 'flex', flexWrap: 'wrap', gap: '10px' },
    pauseBtn: { flex: 1, padding: '12px', backgroundColor: '#f59e0b', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' },
    resumeBtn: { flex: 1, padding: '12px', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' },
    submitBtn: { flex: 1, padding: '12px', backgroundColor: '#7c3aed', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' },
    logoutBtn: { padding: '8px 16px', backgroundColor: '#ef4444', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' },
    message: { marginTop: '20px', fontWeight: 'bold' }
};
