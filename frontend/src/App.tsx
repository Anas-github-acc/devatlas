import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth.tsx";
import Layout from "./components/Layout.tsx";
import AuthPage from "./pages/AuthPage.tsx";
import ResetPassword from "./pages/ResetPassword.tsx";
import Overview from "./pages/Overview.tsx";
import ProjectDetail from "./pages/ProjectDetail.tsx";
import Projects from "./pages/Projects.tsx";
import ProjectForm from "./pages/ProjectForm.tsx";
import Settings from "./pages/Settings.tsx";
import Soon from "./pages/Soon.tsx";
import type { JSX } from "react";

function Protected({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-navy text-muted">
        Loading…
      </div>
    );
  }
  if (!user) return <Navigate to="/auth/login" replace />;
  return children;
}

function GuestOnly({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-navy text-muted">
        Loading…
      </div>
    );
  }
  if (user) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          {/* Both auth routes render the same AuthPage component, so
              React keeps it mounted across the switch and the curtain
              animation plays (login redesign, 2026-12-01). */}
          <Route
            path="/auth/login"
            element={
              <GuestOnly>
                <AuthPage />
              </GuestOnly>
            }
          />
          <Route
            path="/auth/register"
            element={
              <GuestOnly>
                <AuthPage />
              </GuestOnly>
            }
          />
          <Route
            path="/auth/reset"
            element={
              <GuestOnly>
                <ResetPassword />
              </GuestOnly>
            }
          />
          <Route
            path="/"
            element={
              <Protected>
                <Layout />
              </Protected>
            }
          >
            <Route index element={<Overview />} />
            <Route path="projects" element={<Projects />} />
            <Route path="incidents" element={<Soon kind="incidents" />} />
            <Route path="projects/new" element={<ProjectForm />} />
            <Route path="projects/:id" element={<ProjectDetail />} />
            <Route path="projects/:id/edit" element={<ProjectForm />} />
            <Route path="settings" element={<Settings />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
