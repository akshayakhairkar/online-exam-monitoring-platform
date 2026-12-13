import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import PortalLayout from '../components/PortalLayout';
import StatusBadge from '../components/StatusBadge';
import formatDateTime from '../utils/formatDateTime';

export default function CandidateSubmissionSuccess() {
    const { sessionId } = useParams();
    const { state } = useLocation();

    if (!state?.submissionConfirmed) {
        return <Navigate to="/candidate" replace />;
    }

    const confirmedSessionId = state.sessionId ?? sessionId;

    return (
        <PortalLayout
            area="candidate"
            title="Exam submitted successfully!"
            description="Your submission has been recorded."
        >
            <section className="surface-card submission-success">
                <span className="submission-success__icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" fill="none">
                        <path d="m5 12.5 4.5 4.5L19 7" />
                    </svg>
                </span>
                <p className="submission-success__message">
                    Your exam session is complete. You can return to your candidate dashboard.
                </p>
                <dl className="submission-success__details">
                    <div>
                        <dt>Session ID</dt>
                        <dd>{confirmedSessionId || 'Not available'}</dd>
                    </div>
                    <div>
                        <dt>Submission time</dt>
                        <dd>{state.submittedAt ? formatDateTime(state.submittedAt) : 'Not available'}</dd>
                    </div>
                    <div>
                        <dt>Final status</dt>
                        <dd><StatusBadge status="SUBMITTED" /></dd>
                    </div>
                </dl>
                <Link className="button button--primary" to="/candidate">
                    Return to candidate dashboard
                </Link>
            </section>
        </PortalLayout>
    );
}
