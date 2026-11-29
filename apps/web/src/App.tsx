import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { AuthProvider } from './contexts/AuthContext';

import ProtectedRoute from './routes/ProtectedRoute';
import PublicRoute from './routes/PublicRoute';
import AdminRoute from './routes/AdminRoute';
import DashboardLayout from './components/dashboard/DashboardLayout';

// Eagerly loaded core entry routes for instant first render
import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import ChatsPage from './pages/dashboard/ChatsPage';

// Lazy-loaded secondary & admin routes to boost Speed Insights RES
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const OverviewPage = lazy(() => import('./pages/dashboard/OverviewPage'));
const ContactsPage = lazy(() => import('./pages/dashboard/ContactsPage'));
const SettingsPage = lazy(() => import('./pages/dashboard/SettingsPage'));
const SupportPage = lazy(() => import('./pages/dashboard/SupportPage'));
const SecretAdminPage = lazy(() => import('./pages/admin/SecretAdminPage'));

function RouteLoader() {
  return (
    <div className="h-[100dvh] w-full bg-[#040B0A] flex items-center justify-center">
      <div className="w-7 h-7 border-2 border-[#00FF85] border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

function AppContent() {
  const location = useLocation();

  return (
    <>
      <Suspense fallback={<RouteLoader />}>
        <Routes>
          {/* Public Routes: Logged-in user ko seedha /dashboard (Chats) par bhejenge */}
          <Route element={<PublicRoute />}>
            <Route path="/" element={<LandingPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
          </Route>

          {/* Protected Dashboard Nested Routes */}
          <Route element={<ProtectedRoute />}>
            <Route path="/dashboard" element={<DashboardLayout />}>
              <Route index element={<ChatsPage key="chats-main" defaultFilter="All" />} />
              <Route path="chats" element={<ChatsPage key="chats-tab" defaultFilter="All" />} />
              <Route path="overview" element={<OverviewPage />} />
              <Route path="contacts" element={<ContactsPage />} />
              <Route path="groups" element={<ChatsPage key="chats-groups" defaultFilter="Groups" />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="support" element={<SupportPage />} />
              <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Route>
          </Route>

          {/* Stealth Admin Route */}
          <Route element={<AdminRoute />}>
            <Route path="/sutra-vault-x9" element={<SecretAdminPage />} />
          </Route>

          {/* Global Fallback */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Suspense>

      <Analytics />
      <SpeedInsights route={location.pathname} />
    </>
  );
}

function App() {
  return (
    <AuthProvider>
      <Router>
        <AppContent />
      </Router>
    </AuthProvider>
  );
}

export default App;