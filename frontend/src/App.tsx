import { Suspense, lazy, type JSX } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth.tsx";
import Layout from "./components/Layout.tsx";
import ErrorBoundary from "./components/ErrorBoundary.tsx";
import AuthPage from "./pages/AuthPage.tsx";
import ResetPassword from "./pages/ResetPassword.tsx";
import Overview from "./pages/Overview.tsx";

/* Batch 6 route-level splitting: the heavier pages (detail with
 * its chart, activity timeline, incidents, form, settings) load
 * on first navigation instead of riding in the entry chunk.
 * Batch 8: Projects joins them — its data table (@tanstack) was
 * the entry chunk's last heavy passenger. */
const Projects = lazy(() => import("./pages/Projects.tsx"));
const ProjectDetail = lazy(() => import("./pages/ProjectDetail.tsx"));
const ProjectForm = lazy(() => import("./pages/ProjectForm.tsx"));
const Settings = lazy(() => import("./pages/Settings.tsx"));
const Incidents = lazy(() => import("./pages/Incidents.tsx"));
const Activity = lazy(() => import("./pages/Activity.tsx"));

function PageFallback() {
  return (
    <div className="flex items-center gap-3 py-10 text-sm text-muted">
      <span className="size-4 animate-spin rounded-full border-2 border-line border-t-accent-bright" aria-hidden="true" />
      Loading…
    </div>
  );
}

function Lazy({ children }: { children: JSX.Element }) {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageFallback />}>{children}</Suspense>
    </ErrorBoundary>
  );
}

function Protected({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-navy text-muted">
        Loading…
      </main>
    );
  }
  if (!user) return <Navigate to="/auth/login" replace />;
  return children;
}

function GuestOnly({ children }: { children: JSX.Element }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-navy text-muted">
        Loading…
      </main>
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
            <Route
              index
              element={
                <ErrorBoundary>
                  <Overview />
                </ErrorBoundary>
              }
            />
            <Route path="projects" element={<Lazy><Projects /></Lazy>} />
            <Route path="incidents" element={<Lazy><Incidents /></Lazy>} />
            <Route path="activity" element={<Lazy><Activity /></Lazy>} />
            <Route path="projects/new" element={<Lazy><ProjectForm /></Lazy>} />
            <Route path="projects/:id" element={<Lazy><ProjectDetail /></Lazy>} />
            <Route path="projects/:id/edit" element={<Lazy><ProjectForm /></Lazy>} />
            <Route path="settings" element={<Lazy><Settings /></Lazy>} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
