import { Link } from 'react-router-dom';
import BrandMark from '../components/BrandMark';
import ThemeToggle from '../components/ThemeToggle';

const capabilities = [
    {
        number: '01',
        icon: (
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M12 3 19 6v5.4c0 4.5-2.9 7.6-7 9.6-4.1-2-7-5.1-7-9.6V6l7-3Z" />
                <path d="m9 12 2 2 4-4" />
            </svg>
        ),
        title: 'Candidate sign-in',
        copy: 'Sign in with your candidate account to start and manage a session.',
    },
    {
        number: '02',
        icon: (
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <rect x="4" y="5" width="16" height="14" rx="3" />
                <circle cx="12" cy="11" r="3" />
                <path d="M8 17c.8-1.6 2.1-2.4 4-2.4s3.2.8 4 2.4" />
            </svg>
        ),
        title: 'Camera and focus checks',
        copy: 'Face checks run in your browser. The app records supported camera and focus events; video is not sent to the API.',
    },
    {
        number: '03',
        icon: (
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M5 19V5M5 19h15" />
                <path d="m8 15 3-4 3 2 4-6" />
                <path d="M16 7h2v2" />
            </svg>
        ),
        title: 'Session reports',
        copy: 'Invigilators can review session status, alerts, scores, evidence, and cohort analytics.',
    },
];

export default function WelcomePage() {
    return (
        <main className="landing">
            <header className="site-header page-wrap">
                <Link to="/" aria-label="ExamGuard home" className="brand-link">
                    <BrandMark />
                </Link>
                <nav className="site-nav" aria-label="Main navigation">
                    <ThemeToggle />
                    <Link className="nav-link" to="/admin-login">
                        Admin login
                    </Link>
                    <Link className="button button--small button--outline" to="/login">Sign in</Link>
                    <Link className="button button--small button--primary" to="/register">Create account</Link>
                </nav>
            </header>

            <section className="landing-hero page-wrap">
                <div className="landing-hero__copy">
                    <div className="eyebrow"><span className="eyebrow__dot" /> ONLINE EXAMINATION PLATFORM</div>
                    <h1>Online examinations<br /><span>with session monitoring.</span></h1>
                    <p className="landing-hero__lede">
                        Candidates can sign in and start a monitored session. Administrators can
                        view session reports.
                    </p>
                    <div className="landing-hero__actions">
                        <Link className="button button--primary button--large" to="/register">
                            Create candidate account <span aria-hidden="true">→</span>
                        </Link>
                        <Link className="button button--text button--large" to="/login">Candidate sign in</Link>
                    </div>
                    <div className="landing-hero__assurance">
                        <span className="assurance-icon" aria-hidden="true">✓</span>
                        <span>Sign in. Start a session. View reports.</span>
                    </div>
                </div>

                <div className="hero-visual" aria-label="Example session display">
                    <div className="hero-illustration">
                        <div className="hero-illustration__topline">
                            <span className="hero-illustration__window-dots"><i /><i /><i /></span>
                            <span>EXAMPLE SESSION</span>
                            <span className="hero-illustration__live"><i /> Not started</span>
                        </div>
                        <div className="hero-illustration__body">
                            <div className="hero-illustration__portrait">
                                <svg viewBox="0 0 100 100" fill="none" aria-hidden="true">
                                    <circle cx="50" cy="50" r="46" fill="#D9ECE6" />
                                    <path d="M24 79c3-15 12-23 26-23s23 8 26 23" fill="#197A70" />
                                    <circle cx="50" cy="39" r="17" fill="#F0BE9D" />
                                    <path d="M32 38c0-14 8-23 19-23 13 0 20 9 18 24-5-7-11-10-19-10-6 0-12 3-18 9Z" fill="#354C49" />
                                </svg>
                                <span className="hero-illustration__check">✓</span>
                            </div>
                            <div className="hero-illustration__details">
                                <span className="hero-illustration__label">CANDIDATE</span>
                                <strong>Session status</strong>
                                <p>Camera checks run in this browser</p>
                                <div className="hero-illustration__progress"><span /></div>
                                <small>Example only</small>
                            </div>
                        </div>
                        <div className="hero-illustration__footer">
                            <span className="hero-illustration__shield">✓</span>
                            <span>Candidate sign-in</span>
                            <span className="hero-illustration__divider" />
                            <span>Camera checks</span>
                        </div>
                    </div>
                    <div className="hero-note"><span className="hero-note__icon">✦</span> Sign in to begin</div>
                </div>
            </section>

            <section className="capabilities page-wrap" aria-labelledby="capabilities-heading">
                <div className="section-heading">
                    <span className="eyebrow">EXAMGUARD FEATURES</span>
                    <h2 id="capabilities-heading">Candidate sessions and admin reports</h2>
                </div>
                <div className="capability-grid">
                    {capabilities.map((item) => (
                        <article className="capability-card" key={item.number}>
                            <div className="capability-card__top">
                                <span className="capability-card__icon">{item.icon}</span>
                                <span className="capability-card__number">{item.number}</span>
                            </div>
                            <h3>{item.title}</h3>
                            <p>{item.copy}</p>
                        </article>
                    ))}
                </div>
            </section>

            <footer className="landing-footer page-wrap">
                <BrandMark />
                <p>Monitoring events need review; they do not prove misconduct.</p>
                <Link to="/admin-login">
                    Admin login <span aria-hidden="true">→</span>
                </Link>
            </footer>
        </main>
    );
}
