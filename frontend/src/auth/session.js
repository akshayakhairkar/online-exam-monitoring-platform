export function readStoredAuth() {
    return {
        token: localStorage.getItem('token'),
        role: localStorage.getItem('role'),
    };
}

export function storeAuth(token, role) {
    localStorage.setItem('token', token);
    localStorage.setItem('role', role);
}

export function clearStoredAuth() {
    localStorage.removeItem('token');
    localStorage.removeItem('role');
}

export function readTokenExpiration(token) {
    try {
        const payload = token.split('.')[1];
        if (!payload) return null;

        const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
        const decoded = JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')));
        return Number.isFinite(decoded.exp) ? decoded.exp * 1000 : null;
    } catch {
        return null;
    }
}
