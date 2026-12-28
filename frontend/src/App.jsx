import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthProvider';
import ProtectedRoute from './components/ProtectedRoute';
import CandidateInstructions from './pages/CandidateInstructions';
import CandidateSession from './pages/CandidateSession';
import CandidateSubmissionSuccess from './pages/CandidateSubmissionSuccess';
import CandidateRegister from './pages/CandidateRegister';
import CandidateLogin from './pages/CandidateLogin';
import ExamDashboard from './pages/ExamDashboard';
import AdminDashboard from './pages/AdminDashboard';
import AdminLogin from './pages/AdminLogin';
import AdminReports from './pages/AdminReports';
import AdminAlerts from './pages/admin/AdminAlerts';
import AdminAIDemo from './pages/admin/AdminAIDemo';
import WelcomePage from './pages/WelcomePage';

function App() {
    return (
        <BrowserRouter>
            <AuthProvider>
                <Routes>
                    <Route path="/" element={<WelcomePage />} />
                    <Route path="/register" element={<CandidateRegister />} />
                    <Route path="/login" element={<CandidateLogin />} />
                    <Route path="/admin-login" element={<AdminLogin />} />
                    <Route element={<ProtectedRoute role="candidate" />}>
                        <Route path="/candidate" element={<ExamDashboard />} />
                        <Route path="/candidate/instructions" element={<CandidateInstructions />} />
                        <Route path="/candidate/session/:sessionId/submitted" element={<CandidateSubmissionSuccess />} />
                        <Route path="/candidate/session/:sessionId" element={<CandidateSession />} />
                        <Route path="/exam" element={<Navigate to="/candidate" replace />} />
                    </Route>
                    <Route element={<ProtectedRoute role="admin" />}>
                        <Route path="/admin" element={<AdminDashboard />} />
                        <Route path="/admin/reports" element={<AdminReports />} />
                        <Route path="/admin/alerts" element={<AdminAlerts />} />
                        <Route path="/admin/ai-demo" element={<AdminAIDemo />} />
                    </Route>
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </AuthProvider>
        </BrowserRouter>
    );
}

export default App;