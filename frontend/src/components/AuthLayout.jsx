import BrandMark from './BrandMark';
import ThemeToggle from './ThemeToggle';

const defaultSteps = [
    'Sign in to your account',
    'Check your session',
    'View session reports',
];

export default function AuthLayout({
    eyebrow,
    title,
    description,
    children,
    footer,
    variant = 'default',
    steps = defaultSteps,
}) {
    const isRegistration = variant === 'registration';
    const isAdminLogin = variant === 'admin-login';

    return (
        <main className={`auth-page auth-page--${variant}`}>
            <section className="auth-aside">
                <BrandMark light />
                <div className="auth-aside__content">
                    <span className="eyebrow eyebrow--light">
                        {isRegistration
                            ? 'CANDIDATE REGISTRATION'
                            : isAdminLogin
                                ? 'ADMINISTRATOR SIGN-IN'
                                : 'CANDIDATE PORTAL'}
                    </span>
                    <h1>
                        {isRegistration
                            ? 'Create a candidate account.'
                            : isAdminLogin
                                ? 'Sign in to view session reports.'
                                : 'Sign in to your candidate account.'}
                    </h1>
                    <p>
                        {isRegistration
                            ? 'Enter your details to create an account and continue to session setup.'
                            : isAdminLogin
                                ? 'Find a session report and review its recorded events.'
                                : 'Sign in to start a session or return to one started in this browser.'}
                    </p>
                    <div className="auth-aside__steps">
                        {steps.map((step, index) => (
                            <div key={step}>
                                <span>0{index + 1}</span>
                                <p>{step}</p>
                            </div>
                        ))}
                    </div>
                </div>
                <p className="auth-aside__footnote">Candidate sessions · Administrator reports</p>
            </section>
            <section className="auth-main">
                <ThemeToggle />
                <header className="auth-mobile-brand"><BrandMark /></header>
                <div className="auth-card">
                    <span className="eyebrow">{eyebrow}</span>
                    <h2>{title}</h2>
                    <p className="auth-card__description">{description}</p>
                    <div className="auth-card__body">{children}</div>
                    {footer && <div className="auth-card__footer">{footer}</div>}
                </div>
            </section>
        </main>
    );
}
