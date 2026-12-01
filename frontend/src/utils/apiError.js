export function getApiErrorMessage(error, fallback) {
    const detail = error.response?.data?.detail;
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail)) {
        return detail
            .map((item) => item.msg || item.message)
            .filter(Boolean)
            .join(' ');
    }
    if (!error.response) {
        return 'The API could not be reached. Check the backend and VITE_API_BASE_URL.';
    }
    return fallback;
}
