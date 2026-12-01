export default function Alert({ children, tone = 'error', role = 'alert' }) {
    if (!children) return null;
    return (
        <div className={`alert alert--${tone}`} role={role}>
            <span className="alert__indicator" aria-hidden="true" />
            <span>{children}</span>
        </div>
    );
}
