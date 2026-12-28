import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import BrandMark from './BrandMark';
import ThemeToggle from './ThemeToggle';

export default function PortalLayout({ area, title, description, children, examMode = false }) {
    const { logout } = useAuth();
    const navigate = useNavigate();
    const isAdmin = area === 'admin';
    const isExamMode = examMode && !isAdmin;
    const home = isAdmin ? '/admin' : '/candidate';

    function handleLogout() {
        logout();
        navigate(isAdmin ? '/admin-login' : '/login', { replace: true });
    }

    return (
        <div className={`portal${isExamMode ? ' portal--exam' : ''}`}>
            <aside className="portal-sidebar">
                <NavLink to={home} className="portal-sidebar__brand" aria-label="ExamGuard portal home">
                    <BrandMark />
                </NavLink>
                <div className="portal-sidebar__section-label">{isAdmin ? 'ADMIN' : 'CANDIDATE'}</div>
                <nav className="portal-nav" aria-label={`${area} navigation`}>
                    {!isAdmin ? (
                        <>
                            <NavLink to="/candidate" end className={({ isActive }) => `portal-nav__link${isActive ? ' is-active' : ''}`}>
                                <span className="portal-nav__icon">◫</span> Overview
                            </NavLink>
                            <NavLink to="/candidate/instructions" className={({ isActive }) => `portal-nav__link${isActive ? ' is-active' : ''}`}>
                                <span className="portal-nav__icon">↗</span> Session preparation
                            </NavLink>
                        </>
                    ) : (
                        <>
                            <NavLink to="/admin" end className={({ isActive }) => `portal-nav__link${isActive ? ' is-active' : ''}`}>
                                <span className="portal-nav__icon">▦</span> Platform Overview
                            </NavLink>
                            <NavLink to="/admin/reports" end className={({ isActive }) => `portal-nav__link${isActive ? ' is-active' : ''}`}>
                                <span className="portal-nav__icon">▤</span> Session Reports
                            </NavLink>
                            <NavLink to="/admin/alerts" end className={({ isActive }) => `portal-nav__link${isActive ? ' is-active' : ''}`}>
                                <span className="portal-nav__icon" aria-hidden="true">⚑</span> Integrity Alerts
                            </NavLink>
                            <NavLink to="/admin/ai-demo" end className={({ isActive }) => `portal-nav__link${isActive ? ' is-active' : ''}`}>
                                <span className="portal-nav__icon" aria-hidden="true">✦</span> AI Integrity Reports
                            </NavLink>
                        </>
                    )}
                </nav>
                <div className="portal-sidebar__bottom">
                    <div className="sidebar-note">
                        <span className="sidebar-note__icon" aria-hidden="true">i</span>
                        <p>
                            {isAdmin
                                ? 'The score is a review aid, not proof of misconduct.'
                                : 'Video is processed in your browser and is not sent to the API.'}
                        </p>
                    </div>
                    <button className="portal-signout" type="button" onClick={handleLogout}>
                        <span aria-hidden="true">↪</span> Sign out
                    </button>
                </div>
            </aside>
            <div className="portal-main">
                <header className="portal-topbar">
                    <div className="portal-topbar__mobile-brand"><BrandMark /></div>
                    <div className="portal-topbar__breadcrumb">
                        <span>ExamGuard</span><span aria-hidden="true">/</span>
                        <strong>{isAdmin ? title : isExamMode ? 'Active examination' : 'Candidate dashboard'}</strong>
                    </div>
                    <ThemeToggle />
                    <div className="portal-topbar__identity">
                        <span className="identity-dot" />
                        <span>{isAdmin ? 'Administrator' : 'Candidate'}</span>
                    </div>
                    <button className="portal-topbar__signout" type="button" onClick={handleLogout}>
                        Sign out
                    </button>
                </header>
                <main className="portal-content">
                    {!isExamMode && (
                        <div className="portal-page-heading">
                            <div>
                                <span className="eyebrow">{isAdmin ? title.toUpperCase() : 'CANDIDATE DASHBOARD'}</span>
                                <h1>{title}</h1>
                                {description && <p>{description}</p>}
                            </div>
                        </div>
                    )}
                    {children}
                </main>
                <footer className="portal-footer">
                    <span>ExamGuard</span>
                    <span>Candidate sessions · Administrator reports</span>
                </footer>
            </div>
        </div>
    );
}
