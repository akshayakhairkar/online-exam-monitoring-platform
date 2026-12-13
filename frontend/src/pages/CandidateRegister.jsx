import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { captureRegistrationPhoto, registerCandidate } from '../api/examGuardApi';
import Alert from '../components/Alert';
import AuthLayout from '../components/AuthLayout';
import LoadingButton from '../components/LoadingButton';
import { getApiErrorMessage } from '../utils/apiError';

export default function CandidateRegister() {
    const [form, setForm] = useState({ name: '', email: '', password: '', confirmPassword: '' });
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [stage, setStage] = useState('register');
    const [candidateId, setCandidateId] = useState(null);
    const [photoError, setPhotoError] = useState('');
    const [photoCaptured, setPhotoCaptured] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    const [showConfirmPassword, setShowConfirmPassword] = useState(false);
    const { login } = useAuth();
    const navigate = useNavigate();

    async function handleSubmit(event) {
        event.preventDefault();
        setError('');

        if (form.password !== form.confirmPassword) {
            setError('The passwords do not match.');
            return;
        }
        if (form.password.length < 8 || form.password.length > 128) {
            setError('Use a password between 8 and 128 characters.');
            return;
        }

        setLoading(true);
        try {
            const { data } = await registerCandidate({
                name: form.name.trim(),
                email: form.email.trim(),
                password: form.password,
            });
            if (!data.access_token) {
                throw new Error(
                    'Registration succeeded, but this API did not return the milestone-2 access token. Sign-in is not available from this response.',
                );
            }
            setCandidateId(data.candidate_id);
            login(data.access_token, 'candidate');
            setStage('photo');
        } catch (requestError) {
            setError(getApiErrorMessage(requestError, 'Unable to create your account.'));
        } finally {
            setLoading(false);
        }
    }

    async function handlePhotoCapture() {
        setPhotoError('');
        setLoading(true);
        try {
            await captureRegistrationPhoto(candidateId);
            setPhotoCaptured(true);
        } catch (requestError) {
            const apiMessage = getApiErrorMessage(requestError, 'The camera could not capture a registration photo.');
            const retryGuidance = requestError.response
                ? 'Check camera permission and availability on the computer running the backend, then retry.'
                : 'Check that the backend is running and reachable, then retry.';
            setPhotoError(
                `${apiMessage} ${retryGuidance} Your account has been created; capture must succeed before you can continue.`,
            );
        } finally {
            setLoading(false);
        }
    }

    if (stage === 'photo') {
        return (
            <AuthLayout
                variant="registration"
                steps={['Create your account', 'Capture registration photo', 'Open your dashboard']}
                eyebrow="ACCOUNT CREATED"
                title="Registration photo"
                description="Capture a registration photo to continue to your dashboard."
                footer={<>Already registered? <Link to="/login">Sign in</Link></>}
            >
                <div className="photo-capture-card">
                    <div className="photo-capture-card__icon" aria-hidden="true">
                        <svg viewBox="0 0 48 48" fill="none">
                            <path d="M8 15h7l3-4h12l3 4h7v22H8V15Z" />
                            <circle cx="24" cy="25" r="7" />
                        </svg>
                    </div>
                    <h3>{photoCaptured ? 'Registration photo saved' : 'Capture registration photo'}</h3>
                    <p>
                        The camera opens on the computer running the backend. Follow its prompt to
                        capture the photo. Camera permission is managed on that computer.
                    </p>
                    <Alert tone="info" role="status">
                        Candidate ID {candidateId}. Keep the camera window open and follow its capture prompt.
                    </Alert>
                    {photoError && <Alert>{photoError}</Alert>}
                    {!photoCaptured && (
                        <LoadingButton
                            type="button"
                            className="button button--secondary button--full"
                            onClick={handlePhotoCapture}
                            loading={loading}
                        >
                            {photoError ? 'Retry camera capture' : 'Open registration camera'}
                        </LoadingButton>
                    )}
                    {photoCaptured && (
                        <>
                            <Alert tone="success" role="status">Registration photo saved.</Alert>
                            <p className="photo-capture-note">
                                The backend confirmed the capture. A photo preview and retake option are not available here.
                            </p>
                        </>
                    )}
                    {photoCaptured && (
                        <button
                            type="button"
                            className="button button--primary button--full"
                            onClick={() => navigate('/candidate', { replace: true })}
                            disabled={loading}
                        >
                            Continue to candidate dashboard
                        </button>
                    )}
                </div>
            </AuthLayout>
        );
    }

    return (
        <AuthLayout
            variant="registration"
            steps={['Enter your details', 'Choose a password', 'Continue to the dashboard']}
            eyebrow="CANDIDATE REGISTRATION"
            title="Create your account"
            description="Enter your details to create a candidate account."
            footer={<>Already registered? <Link to="/login">Sign in to your account</Link></>}
        >
            {error && <Alert>{error}</Alert>}
            <form className="form-stack" onSubmit={handleSubmit}>
                <label className="form-field">
                    <span>Full name</span>
                    <input
                        name="name"
                        autoComplete="name"
                        placeholder="Your full name"
                        value={form.name}
                        onChange={(event) => setForm({ ...form, name: event.target.value })}
                        minLength={2}
                        maxLength={100}
                        required
                    />
                </label>
                <label className="form-field">
                    <span>Email address</span>
                    <input
                        name="email"
                        type="email"
                        autoComplete="email"
                        placeholder="you@example.com"
                        value={form.email}
                        onChange={(event) => setForm({ ...form, email: event.target.value })}
                        maxLength={150}
                        required
                    />
                </label>
                <label className="form-field">
                    <span>Password <small>8–128 characters</small></span>
                    <span className="input-with-action">
                        <input
                            name="password"
                            type={showPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            placeholder="Create a password"
                            value={form.password}
                            onChange={(event) => setForm({ ...form, password: event.target.value })}
                            minLength={8}
                            maxLength={128}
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
                <label className="form-field">
                    <span>Confirm password</span>
                    <span className="input-with-action">
                        <input
                            name="confirmPassword"
                            type={showConfirmPassword ? 'text' : 'password'}
                            autoComplete="new-password"
                            placeholder="Enter your password again"
                            value={form.confirmPassword}
                            onChange={(event) => setForm({ ...form, confirmPassword: event.target.value })}
                            required
                        />
                        <button
                            type="button"
                            className="input-action"
                            onClick={() => setShowConfirmPassword((visible) => !visible)}
                            aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                        >
                            {showConfirmPassword ? 'Hide' : 'Show'}
                        </button>
                    </span>
                </label>
                <LoadingButton className="button button--primary button--full" type="submit" loading={loading}>
                    Create candidate account
                </LoadingButton>
                <p className="form-note">
                    Phone numbers are not supported by the current API.
                </p>
            </form>
        </AuthLayout>
    );
}
