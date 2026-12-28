const STATUS_LABELS = {
    IN_PROGRESS: 'In progress',
    PAUSED: 'Paused',
    SUBMITTED: 'Submitted',
    DISQUALIFIED: 'Disqualified',
    NOT_STARTED: 'Not started',
};

export default function StatusBadge({ status }) {
    const tone = String(status || '').toLowerCase();
    return (
        <span className={`status-badge status-badge--${tone}`}>
            <span className="status-badge__dot" />
            {STATUS_LABELS[status] || status || 'Unknown'}
        </span>
    );
}
