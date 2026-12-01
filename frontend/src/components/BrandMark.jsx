export default function BrandMark({ light = false }) {
    return (
        <span className={`brand-mark${light ? ' brand-mark--light' : ''}`}>
            <span className="brand-mark__icon" aria-hidden="true">
                <svg viewBox="0 0 32 32" fill="none">
                    <path d="M16 3.5 26.5 7v8.4c0 6.7-4.4 11.1-10.5 13.1C9.9 26.5 5.5 22.1 5.5 15.4V7L16 3.5Z" />
                    <path d="m11.5 15.8 3 3 6.4-6.4" />
                </svg>
            </span>
            <span className="brand-mark__name">ExamGuard</span>
        </span>
    );
}
