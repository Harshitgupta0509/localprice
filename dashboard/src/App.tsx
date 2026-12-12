import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './auth';
import { DashboardLayout } from './components/DashboardLayout';
import { ApiKeysPage } from './pages/ApiKeysPage';
import { AuthPage } from './pages/AuthPage';
import { OverviewPage } from './pages/OverviewPage';
import { PricingRulesPage } from './pages/PricingRulesPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { QuotesPage } from './pages/QuotesPage';
import { SettingsPage } from './pages/SettingsPage';
import { UsagePage } from './pages/UsagePage';
import { FeedbackPage } from './pages/FeedbackPage';
import { OwnerConsolePage } from './pages/OwnerConsolePage';
import { OwnerLoginPage } from './pages/OwnerLoginPage';
import { PlaygroundPage } from './pages/PlaygroundPage';
import { PricingPage } from './pages/PricingPage';

export function App() {
  const { user, loading, isPlatformAdmin } = useAuth();
  if (loading) return <div className="center-screen" role="status"><span className="loader" aria-hidden="true" />Loading LocalPrice…</div>;
  return <Routes>
    <Route path="/login" element={user ? <Navigate to="/app" /> : <AuthPage mode="login" />} />
    <Route path="/signup" element={<AuthPage mode="signup" />} />
    <Route path="/sign-up" element={<AuthPage mode="signup" />} />
    <Route path="/owner/login" element={<OwnerLoginPage />} />
    <Route path="/owner" element={!user ? <Navigate to="/owner/login" replace /> : isPlatformAdmin ? <OwnerConsolePage /> : <Navigate to="/owner/login" replace />} />
    <Route path="app" element={user ? <DashboardLayout /> : <Navigate to="/login" replace />}>
      <Route index element={<OverviewPage />} />
      <Route path="playground" element={<PlaygroundPage />} />
      <Route path="projects" element={<ProjectsPage />} />
      <Route path="api-keys" element={<ApiKeysPage />} />
      <Route path="pricing" element={<PricingPage />} />
      <Route path="pricing-rules" element={<PricingRulesPage />} />
      <Route path="quotes" element={<QuotesPage />} />
      <Route path="usage" element={<UsagePage />} />
      <Route path="feedback" element={<FeedbackPage />} />
      <Route path="settings" element={<SettingsPage />} />
    </Route>
    <Route path="*" element={<Navigate to="/" />} />
  </Routes>;
}
