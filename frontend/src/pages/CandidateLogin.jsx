import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import Alert from '../components/Alert';
import AuthLayout from '../components/AuthLayout';
import LoadingButton from '../components/LoadingButton';
import { loginCandidate } from '../api/examGuardApi';
import { getApiErrorMessage } from '../utils/apiError';

export default function CandidateLogin() {
    const [form, setForm] = useState({ email: '', password: '' });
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
            const { data } = await loginCandidate(form);
            if (data.role !== 'candidate') {
                throw new Error('The server did not return a candidate account.');
            }
            login(data.access_token, data.role);
            navigate(location.state?.from?.pathname || '/candidate', { replace: true });
        } catch (requestError) {
            setError(
                requestError.message === 'The server did not return a candidate account.'
                    ? requestError.message
                    : getApiErrorMessage(requestError, 'Unable to sign in. Check your email and password.'),
            );
        } finally {
            setLoading(false);
        }
    }

    return (
        <AuthLayout
            variant="candidate-login"
            steps={['Enter your email and password', 'Check your session', 'Continue to the dashboard']}
            eyebrow="CANDIDATE ACCESS"
            title="Welcome back"
            description="Sign in to start a session or return to one you started in this browser."
            footer={(
                <>
                    <span>New to ExamGuard? <Link to="/register">Create a candidate account</Link></span>
                    <span>
                        Administrator?{' '}
                        <Link to="/admin-login">
                            Admin login
                        </Link>
                    </span>
                </>
            )}
        >
            {location.state?.expired && (
                <Alert tone="warning" role="status">Your sign-in has expired. Please sign in again.</Alert>
            )}
            {error && <Alert>{error}</Alert>}
            <form className="form-stack" onSubmit={handleSubmit}>
                <label className="form-field">
                    <span>Email address</span>
                    <input
                        type="email"
                        name="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={form.email}
                        onChange={(event) => setForm({ ...form, email: event.target.value })}
                        maxLength={150}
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
                    Sign in to candidate portal
                </LoadingButton>
            </form>
            <Link className="subtle-link auth-back-link" to="/">← Back to ExamGuard</Link>
        </AuthLayout>
    );
}
