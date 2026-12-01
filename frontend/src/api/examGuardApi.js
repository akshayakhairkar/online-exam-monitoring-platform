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

export function getSessionReport(sessionId) {
    return API.get(`/sessions/${sessionId}/report`);
}
