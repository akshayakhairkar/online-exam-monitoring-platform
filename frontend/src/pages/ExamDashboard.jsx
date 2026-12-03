import { useCallback, useEffect, useState } from 'react';
import API from '../api/axios';
import { useNavigate } from 'react-router-dom';
import FacePresenceMonitor from './components/FacePresenceMonitor';
import formatDateTime from '../utils/formatDateTime';
import aiDemoQuestions from '../data/aiDemoQuestions';

export default function ExamDashboard() {
    const [sessionId, setSessionId] = useState(null);
    const [status, setStatus] = useState('');
    const [answers, setAnswers] = useState({});
    const [score, setScore] = useState(null);
    const [message, setMessage] = useState('');
    const [monitoringMessage, setMonitoringMessage] = useState('');
    const [loggingOut, setLoggingOut] = useState(false);
    const navigate = useNavigate();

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
                    setStatus(data.session_status);
                    setMessage(
                        `You have been disqualified because your integrity score fell to 60 or lower (${data.integrity_score}/100).`
                    );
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
    }, [sessionId, status]);

    const startExam = async () => {
        try {
            const res = await API.post('/sessions/start');
            setSessionId(res.data.id);
            setStatus(res.data.status);
            setMessage(`✅ Exam started! Session ID: ${res.data.id}`);
        } catch (err) {
            setMessage(`❌ ${err.response?.data?.detail}`);
        }
    };

    const pauseExam = async () => {
        const res = await API.post(`/sessions/${sessionId}/pause`);
        setStatus(res.data.status);
        setMessage('⏸️ Exam paused.');
    };

    const resumeExam = async () => {
        const res = await API.post(`/sessions/${sessionId}/resume`);
        setStatus(res.data.status);
        setMessage('▶️ Exam resumed.');
    };

    const submitExam = async () => {
        const res = await API.post(`/sessions/${sessionId}/submit`);
        const finalScore = aiDemoQuestions.reduce(
            (total, question, index) =>
                total + (answers[index] === question.correctOption ? 1 : 0),
            0
        );
        setScore(finalScore);
        setStatus(res.data.status);
        setMessage(
            `✅ Exam submitted at ${formatDateTime(res.data.end_time)}. Your score: ${finalScore}/${aiDemoQuestions.length}.`
        );
    };

    const answeredCount = Object.keys(answers).length;

    const handleDisqualified = useCallback((integrityScore) => {
        setStatus('DISQUALIFIED');
        setMessage(
            `You have been disqualified because your integrity score fell to 60 or lower (${integrityScore}/100).`
        );
    }, []);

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
        <main style={styles.container}>
            <div style={styles.header}>
                <h2>📝 AI Fundamentals Demo Exam</h2>
                <button
                    onClick={handleLogout}
                    disabled={loggingOut}
                    style={styles.logoutBtn}
                >
                    {loggingOut ? 'Submitting...' : 'Logout'}
                </button>
            </div>

            <section style={styles.examInfo}>
                <p>{aiDemoQuestions.length} multiple-choice questions about artificial intelligence.</p>
                <p>
                    {sessionId
                        ? 'Select one option for each question. Your result and explanations appear after submission.'
                        : 'Click Start AI Demo Exam to see the questions.'}
                </p>
            </section>

            {!sessionId ? (
                <button onClick={startExam} style={styles.startBtn}>▶ Start AI Demo Exam</button>
            ) : (
                <>
                    <div style={styles.statusBox}>
                        <p><strong>Session ID:</strong> {sessionId}</p>
                        <p><strong>Status:</strong> <span style={{ color: statusColor(status) }}>{status}</span></p>
                        <p><strong>Questions answered:</strong> {answeredCount}/{aiDemoQuestions.length}</p>
                    </div>
                    {status === 'IN_PROGRESS' && (
                        <FacePresenceMonitor
                            sessionId={sessionId}
                            onDisqualified={handleDisqualified}
                        />
                    )}
                    <section style={styles.questions} aria-label="AI demo exam questions">
                        {aiDemoQuestions.map((question, questionIndex) => {
                            const selectedOption = answers[questionIndex];
                            const isSubmitted = status === 'SUBMITTED';

                            return (
                                <fieldset key={question.question} style={styles.question}>
                                    <legend style={styles.questionTitle}>
                                        {questionIndex + 1}. {question.question}
                                    </legend>
                                    {question.options.map((option, optionIndex) => {
                                        const isCorrect = optionIndex === question.correctOption;
                                        const isSelected = selectedOption === optionIndex;
                                        const showResult = isSubmitted && (isCorrect || isSelected);

                                        return (
                                            <label
                                                key={option}
                                                style={{
                                                    ...styles.option,
                                                    ...(showResult
                                                        ? isCorrect
                                                            ? styles.correctOption
                                                            : styles.incorrectOption
                                                        : {}),
                                                }}
                                            >
                                                <input
                                                    type="radio"
                                                    name={`question-${questionIndex}`}
                                                    value={optionIndex}
                                                    checked={isSelected}
                                                    disabled={status !== 'IN_PROGRESS'}
                                                    onChange={() => setAnswers((current) => ({
                                                        ...current,
                                                        [questionIndex]: optionIndex,
                                                    }))}
                                                />
                                                <span>{option}</span>
                                            </label>
                                        );
                                    })}
                                    {isSubmitted && (
                                        <p style={styles.explanation}>
                                            {selectedOption === question.correctOption
                                                ? 'Correct. '
                                                : selectedOption === undefined
                                                    ? 'Not answered. '
                                                    : 'Incorrect. '}
                                            {question.explanation}
                                        </p>
                                    )}
                                </fieldset>
                            );
                        })}
                    </section>
                    <div style={styles.buttonRow}>
                        <button type="button" onClick={pauseExam} disabled={status !== 'IN_PROGRESS'} style={styles.pauseBtn}>⏸ Pause</button>
                        <button type="button" onClick={resumeExam} disabled={status !== 'PAUSED'} style={styles.resumeBtn}>▶ Resume</button>
                        <button type="button" onClick={submitExam} disabled={status === 'SUBMITTED' || status === 'DISQUALIFIED'} style={styles.submitBtn}>✅ Submit Exam</button>
                    </div>
                    {score !== null && (
                        <p role="status" style={styles.result}>
                            Final score: {score}/{aiDemoQuestions.length} ({Math.round((score / aiDemoQuestions.length) * 100)}%)
                        </p>
                    )}
                </>
            )}
            {message && <p style={styles.message}>{message}</p>}
            {monitoringMessage && <p role="alert" style={styles.message}>{monitoringMessage}</p>}
        </main>
    );
}

const statusColor = (s) => ({ IN_PROGRESS: 'green', PAUSED: 'orange', SUBMITTED: 'blue', DISQUALIFIED: 'red' }[s] || 'gray');

const styles = {
    container: { maxWidth: '900px', margin: '40px auto', padding: '30px', border: '1px solid #ccc', borderRadius: '10px', textAlign: 'left' },
    header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
    examInfo: { padding: '16px', margin: '20px 0', background: '#f9fafb', borderRadius: '8px' },
    startBtn: { width: '100%', padding: '12px', backgroundColor: '#16a34a', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer', fontSize: '16px' },
    statusBox: { background: '#f9fafb', padding: '15px', borderRadius: '8px', marginBottom: '20px' },
    questions: { display: 'grid', gap: '14px', margin: '20px 0' },
    question: { minWidth: 0, margin: 0, padding: '16px', border: '1px solid #d1d5db', borderRadius: '8px' },
    questionTitle: { padding: '0 6px', fontWeight: 'bold', color: 'var(--text-h)' },
    option: { display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '9px', marginTop: '6px', borderRadius: '6px', cursor: 'pointer' },
    correctOption: { background: '#dcfce7', color: '#166534' },
    incorrectOption: { background: '#fee2e2', color: '#991b1b' },
    explanation: { marginTop: '10px', color: 'var(--text)' },
    buttonRow: { display: 'flex', flexWrap: 'wrap', gap: '10px' },
    pauseBtn: { flex: 1, padding: '12px', backgroundColor: '#f59e0b', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' },
    resumeBtn: { flex: 1, padding: '12px', backgroundColor: '#3b82f6', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' },
    submitBtn: { flex: 1, padding: '12px', backgroundColor: '#7c3aed', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' },
    logoutBtn: { padding: '8px 16px', backgroundColor: '#ef4444', color: 'white', border: 'none', borderRadius: '6px', cursor: 'pointer' },
    result: { marginTop: '20px', padding: '16px', background: '#eff6ff', borderRadius: '8px', fontWeight: 'bold' },
    message: { marginTop: '20px', fontWeight: 'bold' }
};
