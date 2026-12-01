import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { loginAdmin } from '../api/examGuardApi';
import Alert from '../components/Alert';
import AuthLayout from '../components/AuthLayout';
import LoadingButton from '../components/LoadingButton';
import { getApiErrorMessage } from '../utils/apiError';

export default function AdminLogin() {
    const [form, setForm] = useState({ username: '', password: '' });
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const { login } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    async function handleSubmit(event) {
        event.preventDefault();
        setError('');
        setLoading(true);
        try {
            const { data } = await loginAdmin(form);
            if (data.role !== 'admin') {
                throw new Error('The server did not return an administrator account.');
            }
            login(data.access_token, data.role);
            navigate(location.state?.from?.pathname || '/admin', { replace: true });
        } catch (requestError) {
            setError(
                requestError.message === 'The server did not return an administrator account.'
                    ? requestError.message
                    : getApiErrorMessage(requestError, 'Unable to sign in. Check your username and password.'),
            );
        } finally {
            setLoading(false);
        }
    }

    return (
        <AuthLayout
            variant="admin-login"
            steps={['Enter your username and password', 'Find a session report', 'View recorded events']}
            eyebrow="ADMINISTRATOR SIGN-IN"
            title="Admin sign-in"
            description="Sign in to find a session report and review its recorded events."
            footer={<>Candidate? <Link to="/login">Go to candidate sign in</Link></>}
        >
            {location.state?.expired && (
                <Alert tone="warning" role="status">Your sign-in has expired. Please sign in again.</Alert>
            )}
            {error && <Alert>{error}</Alert>}
            <form className="form-stack" onSubmit={handleSubmit}>
                <label className="form-field">
                    <span>Username</span>
                    <input
                        name="username"
                        autoComplete="username"
                        placeholder="Administrator username"
                        value={form.username}
                        onChange={(event) => setForm({ ...form, username: event.target.value })}
                        required
                    />
                </label>
                <label className="form-field">
                    <span>Password</span>
                    <span className="input-with-action">
                        <input
                            type={showPassword ? 'text' : 'password'}
                            name="password"
                            autoComplete="current-password"
                            placeholder="Enter your password"
                            value={form.password}
                            onChange={(event) => setForm({ ...form, password: event.target.value })}
                            required
                        />
                        <button
                            type="button"
                            className="input-action"
                            onClick={() => setShowPassword((visible) => !visible)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                        >
                            {showPassword ? 'Hide' : 'Show'}
                        </button>
                    </span>
                </label>
                <LoadingButton className="button button--primary button--full" type="submit" loading={loading}>
                    Sign in to admin portal
                </LoadingButton>
            </form>
            <Link className="subtle-link auth-back-link" to="/">← Back to ExamGuard</Link>
        </AuthLayout>
    );
}
