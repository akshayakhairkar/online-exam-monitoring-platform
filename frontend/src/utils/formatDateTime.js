export default function formatDateTime(value) {
    if (!value) return '—';

    const timestamp = String(value);
    const hasTimezone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(timestamp);
    const date = new Date(hasTimezone ? timestamp : `${timestamp}Z`);

    if (Number.isNaN(date.getTime())) return timestamp;

    return new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
    }).format(date);
}
