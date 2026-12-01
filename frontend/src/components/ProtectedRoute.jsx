import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';

export default function ProtectedRoute({ role }) {
    const { token, role: currentRole } = useAuth();
    const location = useLocation();

    if (!token || currentRole !== role) {
        const loginPath = role === 'admin' ? '/admin-login' : '/login';
        return <Navigate to={loginPath} replace state={{ from: location }} />;
    }

    return <Outlet />;
}
