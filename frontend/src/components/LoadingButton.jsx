export default function LoadingButton({ loading, children, ...props }) {
    return (
        <button {...props} disabled={props.disabled || loading}>
            {loading && <span className="spinner" aria-hidden="true" />}
            {loading ? 'Please wait…' : children}
        </button>
    );
}
