import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AUTH_EXPIRED_EVENT } from '../api/axios';
import { AuthContext } from './AuthContext';
import { clearStoredAuth, readStoredAuth, readTokenExpiration, storeAuth } from './session';

export function AuthProvider({ children }) {
    const [auth, setAuth] = useState(readStoredAuth);
    const location = useLocation();
    const navigate = useNavigate();

    const logout = useCallback(() => {
        clearStoredAuth();
        setAuth({ token: null, role: null });
    }, []);

    const login = useCallback((token, role) => {
        if (!token || !['candidate', 'admin'].includes(role)) {
            throw new Error('The server returned an invalid authentication response.');
        }
        storeAuth(token, role);
        setAuth({ token, role });
    }, []);

    useEffect(() => {
        const handleExpired = () => {
            logout();
            const loginPath = location.pathname.startsWith('/admin') ? '/admin-login' : '/login';
            navigate(loginPath, { replace: true, state: { expired: true } });
        };

        window.addEventListener(AUTH_EXPIRED_EVENT, handleExpired);
        return () => window.removeEventListener(AUTH_EXPIRED_EVENT, handleExpired);
    }, [location.pathname, logout, navigate]);

    useEffect(() => {
        if (!auth.token) return undefined;
        const expiresAt = readTokenExpiration(auth.token);
        if (!expiresAt) return undefined;

        const timer = window.setTimeout(
            () => {
                logout();
                const loginPath = location.pathname.startsWith('/admin') ? '/admin-login' : '/login';
                navigate(loginPath, { replace: true, state: { expired: true } });
            },
            Math.max(0, expiresAt - Date.now()),
        );
        return () => window.clearTimeout(timer);
    }, [auth.token, location.pathname, logout, navigate]);

    const value = useMemo(
        () => ({ ...auth, login, logout }),
        [auth, login, logout],
    );

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
