import { useEffect, useRef, useState } from 'react';
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';
import API from '../../api/axios';

const VISION_WASM_PATH =
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const FACE_MISSING_AFTER_MS = 8000;
const METRICS_FLUSH_INTERVAL_MS = 15000;

export default function FacePresenceMonitor({
    sessionId,
    onDisqualified,
    onEvidenceCaptureReady,
}) {
    const videoRef = useRef(null);
    const cameraUnavailableReportedRef = useRef(false);
    const [cameraStatus, setCameraStatus] = useState('Starting camera...');
    const [errorMessage, setErrorMessage] = useState('');
    const [retryAttempt, setRetryAttempt] = useState(0);

    useEffect(() => {
        let active = true;
        let stream = null;
        let videoTrack = null;
        let detector = null;
        let intervalId = null;
        let metricsIntervalId = null;
        let missingSince = null;
        let faceMissingReported = false;
        let pendingTotalSamples = 0;
        let pendingFacePresentSamples = 0;
        let pendingBatchId = null;
        let metricsFlushInFlight = false;
        let flushQueued = false;

        const captureAndUploadEvidence = async (alertId) => {
            const video = videoRef.current;
            if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
                return 'The webcam has no usable frame.';
            }

            try {
                const canvas = document.createElement('canvas');
                canvas.width = video.videoWidth;
                canvas.height = video.videoHeight;
                const context = canvas.getContext('2d');
                if (!context) {
                    return 'Could not prepare the screenshot image.';
                }
                context.drawImage(video, 0, 0, canvas.width, canvas.height);
                const image = await new Promise((resolve) => {
                    canvas.toBlob(resolve, 'image/jpeg', 0.85);
                });
                if (!image) {
                    return 'The browser could not encode the screenshot.';
                }

                const formData = new FormData();
                formData.append('file', image, 'exam-evidence.jpg');
                await API.post(
                    `/sessions/${sessionId}/alerts/${alertId}/evidence`,
                    formData,
                    { headers: { 'Content-Type': 'multipart/form-data' } }
                );
                return null;
            } catch (error) {
                return (
                    error.response?.data?.detail ||
                    error.message ||
                    'Request failed'
                );
            }
        };

        onEvidenceCaptureReady(captureAndUploadEvidence);

        const flushFaceMetrics = async () => {
            if (metricsFlushInFlight) {
                flushQueued = true;
                return;
            }
            if (pendingTotalSamples === 0) {
                return;
            }

            metricsFlushInFlight = true;
            let batchSaved = false;
            const batch = {
                batch_id: pendingBatchId || crypto.randomUUID(),
                total_samples: pendingTotalSamples,
                face_present_samples: pendingFacePresentSamples,
            };
            pendingBatchId = batch.batch_id;

            try {
                const response = await API.post(
                    `/sessions/${sessionId}/face-metrics`,
                    batch
                );
                pendingTotalSamples -= batch.total_samples;
                pendingFacePresentSamples -= batch.face_present_samples;
                pendingBatchId = null;
                batchSaved = true;
                if (response.data.session_status === 'DISQUALIFIED') {
                    void onDisqualified(
                        response.data.integrity_score,
                        response.data.alert_id
                    );
                }
            } catch (error) {
                if (active) {
                    const detail =
                        error.response?.data?.detail ||
                        error.message ||
                        'Request failed';
                    setErrorMessage(`Could not save face metrics: ${detail}`);
                }
            } finally {
                metricsFlushInFlight = false;
                const flushAgain =
                    flushQueued && pendingTotalSamples > 0 && batchSaved;
                flushQueued = false;
                if (flushAgain) {
                    void flushFaceMetrics();
                }
            }
        };

        const reportEvent = async (eventType) => {
            try {
                const response = await API.post(`/sessions/${sessionId}/events`, {
                    event_type: eventType,
                });
                if (response.data.session_status === 'DISQUALIFIED') {
                    void onDisqualified(
                        response.data.integrity_score,
                        response.data.alert_id
                    );
                }
                return true;
            } catch (error) {
                if (active) {
                    const detail =
                        error.response?.data?.detail ||
                        error.message ||
                        'Request failed';
                    setErrorMessage(`Could not save ${eventType} event: ${detail}`);
                }
                return false;
            }
        };

        const reportCameraUnavailable = async (message) => {
            setCameraStatus('Camera unavailable');
            setErrorMessage(message);
            if (!cameraUnavailableReportedRef.current) {
                cameraUnavailableReportedRef.current = true;
                await reportEvent('CAMERA_UNAVAILABLE');
            }
        };

        const stopStream = () => {
            if (stream) {
                stream.getTracks().forEach((track) => track.stop());
                if (videoRef.current?.srcObject === stream) {
                    videoRef.current.srcObject = null;
                }
                stream = null;
            }
        };

        const checkFace = () => {
            const video = videoRef.current;
            if (!active || !detector || !video || video.readyState < 2) return;

            try {
                const result = detector.detectForVideo(video, performance.now());
                pendingTotalSamples += 1;
                if (result.detections.length > 0) {
                    pendingFacePresentSamples += 1;
                    missingSince = null;
                    faceMissingReported = false;
                    setCameraStatus('Face detected');
                    setErrorMessage('');
                    return;
                }

                if (missingSince === null) {
                    missingSince = Date.now();
                }

                if (Date.now() - missingSince >= FACE_MISSING_AFTER_MS) {
                    setCameraStatus('No face detected');
                    if (!faceMissingReported) {
                        faceMissingReported = true;
                        void reportEvent('FACE_MISSING');
                    }
                } else {
                    setCameraStatus('Checking for face...');
                }
            } catch (error) {
                setCameraStatus('Face detection stopped');
                setErrorMessage(error.message || 'Face detection failed.');
                window.clearInterval(intervalId);
            }
        };

        const handleTrackEnded = () => {
            if (active) {
                void reportCameraUnavailable('The camera disconnected during the exam.');
            }
        };

        const startMonitoring = async () => {
            if (!navigator.mediaDevices?.getUserMedia) {
                await reportCameraUnavailable(
                    'Camera access is not available. Use a supported browser on localhost or HTTPS.'
                );
                return;
            }

            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: {
                        facingMode: 'user',
                        width: { ideal: 640 },
                        height: { ideal: 480 },
                    },
                    audio: false,
                });
            } catch (error) {
                if (active) {
                    const message = error.name === 'NotAllowedError'
                        ? 'Camera permission was denied. Allow camera access, then retry.'
                        : error.name === 'NotFoundError'
                            ? 'No camera was found.'
                            : error.message || 'Could not access the camera.';
                    await reportCameraUnavailable(message);
                }
                return;
            }

            if (!active) {
                stopStream();
                return;
            }

            const video = videoRef.current;
            if (!video) {
                stopStream();
                return;
            }

            video.srcObject = stream;

            try {
                await video.play();
                const vision = await FilesetResolver.forVisionTasks(VISION_WASM_PATH);
                detector = await FaceDetector.createFromOptions(vision, {
                    baseOptions: {
                        modelAssetPath: `${import.meta.env.BASE_URL}models/blaze_face_short_range.tflite`,
                        delegate: 'CPU',
                    },
                    runningMode: 'VIDEO',
                    minDetectionConfidence: 0.6,
                });
            } catch (error) {
                if (active) {
                    setCameraStatus('Face detection unavailable');
                    setErrorMessage(error.message || 'Could not initialize face detection.');
                }
                stopStream();
                return;
            }

            if (!active) {
                detector.close();
                detector = null;
                stopStream();
                return;
            }

            videoTrack = stream.getVideoTracks()[0];
            videoTrack?.addEventListener('ended', handleTrackEnded);
            cameraUnavailableReportedRef.current = false;
            setCameraStatus('Face monitoring active');
            intervalId = window.setInterval(checkFace, 1000);
            metricsIntervalId = window.setInterval(
                () => void flushFaceMetrics(),
                METRICS_FLUSH_INTERVAL_MS
            );
        };

        void startMonitoring();

        return () => {
            active = false;
            window.clearInterval(intervalId);
            window.clearInterval(metricsIntervalId);
            void flushFaceMetrics();
            videoTrack?.removeEventListener('ended', handleTrackEnded);
            stopStream();
            detector?.close();
            onEvidenceCaptureReady(null);
        };
    }, [
        sessionId,
        retryAttempt,
        onDisqualified,
        onEvidenceCaptureReady,
    ]);

    const retryCamera = () => {
        setCameraStatus('Starting camera...');
        setErrorMessage('');
        setRetryAttempt((attempt) => attempt + 1);
    };

    return (
        <section aria-label="Webcam face-presence monitoring" style={styles.container}>
            <video
                ref={videoRef}
                autoPlay
                muted
                playsInline
                style={styles.video}
            />
            <p aria-live="polite">{cameraStatus}</p>
            {errorMessage && <p role="alert">{errorMessage}</p>}
            {(cameraStatus === 'Camera unavailable' ||
                cameraStatus === 'Face detection unavailable') && (
                <button
                    type="button"
                    onClick={retryCamera}
                >
                    Retry camera
                </button>
            )}
        </section>
    );
}

const styles = {
    container: { marginTop: '20px' },
    video: {
        width: '100%',
        maxWidth: '360px',
        borderRadius: '8px',
        backgroundColor: '#111827',
    },
};
