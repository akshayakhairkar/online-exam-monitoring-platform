import { useCallback, useEffect, useRef, useState } from 'react';
import { FaceDetector, FilesetResolver } from '@mediapipe/tasks-vision';
import { recordFaceMetrics, recordMonitoringEvent } from '../../api/examGuardApi';

const VISION_WASM_PATH = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm';
const FACE_MISSING_AFTER_MS = 8000;
const FACE_METRICS_BATCH_SIZE = 10;

export default function FacePresenceMonitor({
    sessionId,
    onEventRecorded,
    onReadinessChange,
    onMonitoringWarningChange,
}) {
    const videoRef = useRef(null);
    const [cameraStatus, setCameraStatus] = useState('Starting camera…');
    const [errorMessage, setErrorMessage] = useState('');
    const [retryAttempt, setRetryAttempt] = useState(0);
    const [cameraReady, setCameraReady] = useState(false);
    const [previewReady, setPreviewReady] = useState(false);
    const [faceDetected, setFaceDetected] = useState(false);

    useEffect(() => {
        onReadinessChange?.({
            cameraReady,
            previewReady,
            faceDetected,
            cameraStatus,
            errorMessage,
        });
    }, [cameraReady, cameraStatus, errorMessage, faceDetected, onReadinessChange, previewReady]);

    const handlePreviewReady = useCallback(() => {
        const video = videoRef.current;
        if (video && video.readyState >= 2 && video.videoWidth > 0) {
            setPreviewReady(true);
            if (sessionId) onMonitoringWarningChange?.('CAMERA_UNAVAILABLE', false);
        }
    }, [onMonitoringWarningChange, sessionId]);

    useEffect(() => {
        let active = true;
        let stream = null;
        let videoTrack = null;
        let detector = null;
        let intervalId = null;
        let missingSince = null;
        let faceMissingReported = false;
        let cameraUnavailableReported = false;
        let totalFaceSamples = 0;
        let facePresentSamples = 0;
        let pendingMetricBatches = [];
        let sendingMetricBatches = false;

        async function reportEvent(eventType) {
            if (!sessionId) return false;
            try {
                const { data } = await recordMonitoringEvent(sessionId, eventType);
                onEventRecorded?.(data);
                return true;
            } catch (error) {
                if (active) {
                    setErrorMessage(
                        error.response?.data?.detail ||
                        error.message ||
                        `Could not record ${eventType}.`,
                    );
                }
                return false;
            }
        }

        async function sendPendingMetricBatches() {
            if (!sessionId || sendingMetricBatches || pendingMetricBatches.length === 0) return;

            sendingMetricBatches = true;
            try {
                while (pendingMetricBatches.length > 0) {
                    const batch = pendingMetricBatches[0];
                    try {
                        const { data } = await recordFaceMetrics(sessionId, batch);
                        pendingMetricBatches.shift();
                        if (typeof data?.session_status === 'string') {
                            onEventRecorded?.({ session_status: data.session_status });
                        }
                    } catch (error) {
                        if (active) {
                            setErrorMessage(
                                error.response?.data?.detail ||
                                error.message ||
                                'Could not record face metrics.',
                            );
                        }
                        return;
                    }
                }
            } finally {
                sendingMetricBatches = false;
            }
        }

        function queueFaceMetricBatch(flushPartial = false) {
            if (!sessionId || totalFaceSamples === 0) return;
            if (!flushPartial && totalFaceSamples < FACE_METRICS_BATCH_SIZE) return;

            pendingMetricBatches.push({
                batch_id: crypto.randomUUID(),
                total_samples: totalFaceSamples,
                face_present_samples: facePresentSamples,
            });
            totalFaceSamples = 0;
            facePresentSamples = 0;
            void sendPendingMetricBatches();
        }

        async function reportCameraUnavailable(message) {
            setCameraStatus('Camera unavailable');
            setErrorMessage(message);
            setCameraReady(false);
            setPreviewReady(false);
            setFaceDetected(false);
            if (sessionId) onMonitoringWarningChange?.('CAMERA_UNAVAILABLE', true);
            if (!cameraUnavailableReported) {
                cameraUnavailableReported = true;
                await reportEvent('CAMERA_UNAVAILABLE');
            }
        }

        function stopStream() {
            if (!stream) return;
            stream.getTracks().forEach((track) => track.stop());
            if (videoRef.current?.srcObject === stream) {
                videoRef.current.srcObject = null;
            }
            stream = null;
        }

        function checkFace() {
            const video = videoRef.current;
            if (!active || !detector || !video || video.readyState < 2) return;

            try {
                const result = detector.detectForVideo(video, performance.now());
                const hasDetectedFace = result.detections.length > 0;
                if (sessionId) {
                    totalFaceSamples += 1;
                    if (hasDetectedFace) facePresentSamples += 1;
                    queueFaceMetricBatch();
                }

                if (hasDetectedFace) {
                    missingSince = null;
                    faceMissingReported = false;
                    if (sessionId) onMonitoringWarningChange?.('FACE_MISSING', false);
                    setFaceDetected(true);
                    setCameraStatus('Face detected');
                    setErrorMessage('');
                    return;
                }

                setFaceDetected(false);
                if (missingSince === null) missingSince = Date.now();
                if (Date.now() - missingSince >= FACE_MISSING_AFTER_MS) {
                    setCameraStatus('No face detected');
                    if (!faceMissingReported) {
                        faceMissingReported = true;
                        if (sessionId) onMonitoringWarningChange?.('FACE_MISSING', true);
                        void reportEvent('FACE_MISSING');
                    }
                } else {
                    setCameraStatus('Checking for face…');
                }
            } catch (error) {
                setFaceDetected(false);
                setCameraStatus('Face detection stopped');
                setErrorMessage(error.message || 'Face detection failed.');
                window.clearInterval(intervalId);
            }
        }

        function handleTrackEnded() {
            if (!active) return;
            void reportCameraUnavailable(
                sessionId
                    ? 'The camera disconnected during the session.'
                    : 'The camera disconnected. Reconnect it, then retry.',
            );
        }

        async function startMonitoring() {
            if (!navigator.mediaDevices?.getUserMedia) {
                await reportCameraUnavailable(
                    'Camera access requires a supported browser on localhost or HTTPS.',
                );
                return;
            }

            try {
                stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
                    audio: false,
                });
            } catch (error) {
                if (active) {
                    const message = error.name === 'NotAllowedError'
                        ? 'Camera permission was denied. Allow camera access, then retry.'
                        : error.name === 'NotFoundError'
                            ? 'No camera was found on this device.'
                            : error.message || 'Could not access the camera.';
                    await reportCameraUnavailable(message);
                }
                return;
            }

            if (!active) {
                stopStream();
                return;
            }

            setCameraReady(true);
            const video = videoRef.current;
            if (!video) {
                stopStream();
                setCameraReady(false);
                return;
            }
            video.srcObject = stream;

            try {
                await video.play();
                if (video.readyState >= 2 && video.videoWidth > 0) handlePreviewReady();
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
                    setErrorMessage(
                        error.message || 'Could not initialize face detection. Check your internet connection and retry.',
                    );
                    setFaceDetected(false);
                }
                setPreviewReady(false);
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
            setCameraStatus('Face monitoring active');
            intervalId = window.setInterval(checkFace, 1000);
        }

        void startMonitoring();

        return () => {
            active = false;
            window.clearInterval(intervalId);
            queueFaceMetricBatch(true);
            void sendPendingMetricBatches();
            videoTrack?.removeEventListener('ended', handleTrackEnded);
            stopStream();
            detector?.close();
        };
    }, [handlePreviewReady, onEventRecorded, onMonitoringWarningChange, sessionId, retryAttempt]);

    function retryCamera() {
        setCameraStatus('Starting camera…');
        setErrorMessage('');
        setCameraReady(false);
        setPreviewReady(false);
        setFaceDetected(false);
        setRetryAttempt((attempt) => attempt + 1);
    }

    const statusDescription = {
        'Starting camera…': 'Starting the camera and face checks.',
        'Face monitoring active': 'Camera is active. Move into the view for a face check.',
        'Face detected': 'A face is visible in the camera preview.',
        'Checking for face…': 'Looking for a face. Center your face in the camera view.',
        'No face detected': 'No face detected. Center your face in the camera view.',
        'Camera unavailable': 'Camera unavailable. Check browser permission and camera connection.',
        'Face detection unavailable': 'Face detection could not start. Check your connection and retry.',
        'Face detection stopped': 'Face detection stopped. Retry the face checks.',
    }[cameraStatus] || cameraStatus;

    return (
        <div className="face-monitor">
            <div className="face-monitor__video-wrap">
                <video
                    ref={videoRef}
                    autoPlay
                    muted
                    playsInline
                    aria-label="Local camera preview"
                    onLoadedData={handlePreviewReady}
                    onPlaying={handlePreviewReady}
                />
                <span className={`face-monitor__badge${cameraStatus === 'Face detected' || cameraStatus === 'Face monitoring active' ? ' is-ready' : ''}`}>
                    <span />{cameraStatus}
                </span>
            </div>
            <p className="face-monitor__status" aria-live="polite">
                {statusDescription}
            </p>
            {errorMessage && <p className="inline-error" role="alert">{errorMessage}</p>}
            {(cameraStatus === 'Camera unavailable'
                || cameraStatus === 'Face detection unavailable'
                || (!sessionId && cameraStatus === 'Face detection stopped')
                || (!sessionId && cameraStatus !== 'Starting camera…' && !previewReady)) && (
                <button className="button button--outline button--small" type="button" onClick={retryCamera}>
                    Retry camera
                </button>
            )}
        </div>
    );
}
