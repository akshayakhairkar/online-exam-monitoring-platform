import API from './axios';

export function registerCandidate(payload) {
    return API.post('/candidates/register', payload, { skipAuthExpiry: true });
}

export function loginCandidate(payload) {
    return API.post('/auth/login', payload, { skipAuthExpiry: true });
}

export function loginAdmin(payload) {
    return API.post('/auth/admin-login', payload, { skipAuthExpiry: true });
}

export function captureRegistrationPhoto(candidateId) {
    return API.post(`/candidates/${candidateId}/capture-photo`);
}

export function getSession(sessionId) {
    return API.get(`/sessions/${sessionId}`);
}

export function startSession() {
    return API.post('/sessions/start');
}

export function updateSession(sessionId, action) {
    return API.post(`/sessions/${sessionId}/${action}`);
}

export function recordMonitoringEvent(sessionId, eventType) {
    return API.post(`/sessions/${sessionId}/events`, { event_type: eventType });
}

export function recordFaceMetrics(sessionId, payload) {
    return API.post(`/sessions/${sessionId}/face-metrics`, payload);
}

export function getSessionReport(sessionId) {
    return API.get(`/sessions/${sessionId}/report`);
}

export function getPlatformAnalytics() {
    return API.get('/admin/analytics');
}

export function getAdminAlerts() {
    return API.get('/admin/alerts');
}

/**
 * @param {'OPEN' | 'REVIEWED' | 'RESOLVED'} status
 */
export function updateAdminAlertStatus(alertId, status) {
    return API.patch(`/admin/alerts/${alertId}`, { status });
}

export function getAdminAlertEvidence(alertId) {
    return API.get(`/admin/alerts/${alertId}/evidence`, { responseType: 'blob' });
}

export function uploadAlertEvidence(sessionId, alertId, file) {
    const formData = new FormData();
    formData.append('file', file);
    return API.post(`/sessions/${sessionId}/alerts/${alertId}/evidence`, formData);
}
