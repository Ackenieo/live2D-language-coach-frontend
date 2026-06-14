import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { LoginPage } from './modules/auth/LoginPage.tsx';
import { getStoredAuth, logout as doLogout } from './lib/auth.ts';
import type { AuthTokens } from './lib/auth.ts';
import { useCallback, useState } from 'react';
import { CallPage } from './pages/CallPage.tsx';
import { SessionSummaryPage } from './pages/SessionSummaryPage.tsx';
import type { SessionSummary } from './types/session.ts';

function AppShell() {
  const navigate = useNavigate();
  const [auth, setAuth] = useState<AuthTokens | null>(() => getStoredAuth());
  const [isLoggedIn, setIsLoggedIn] = useState(() => !!getStoredAuth()?.accessToken);
  const [latestSessionSummary, setLatestSessionSummary] = useState<SessionSummary | null>(null);

  function handleLogin(tokens: AuthTokens) {
    setAuth(tokens);
    setIsLoggedIn(true);
  }

  const handleLogout = useCallback(() => {
    doLogout();
    setAuth(null);
    setIsLoggedIn(false);
    setLatestSessionSummary(null);
    navigate('/');
  }, [navigate]);

  const handleSessionEnd = useCallback((summary: SessionSummary) => {
    setLatestSessionSummary(summary);
    navigate(`/summary/${summary.sessionId}`);
  }, [navigate]);

  const handleStartNewSession = useCallback(() => {
    setLatestSessionSummary(null);
    navigate('/');
  }, [navigate]);

  if (!isLoggedIn) {
    return <LoginPage onLogin={handleLogin} />;
  }

  return (
    <Routes>
      <Route
        path="/"
        element={<CallPage auth={auth} onLogout={handleLogout} onSessionEnd={handleSessionEnd} />}
      />
      <Route
        path="/summary/:sessionId"
        element={<SessionSummaryPage initialSummary={latestSessionSummary} onStartNewSession={handleStartNewSession} />}
      />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return <AppShell />;
}
