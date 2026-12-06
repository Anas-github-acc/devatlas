import { Component, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";

/* Batch 8: route-level error boundary. A render crash in one page
 * (a bad payload shape, a chunk that failed to load after a
 * deploy) shows an honest panel with a way out instead of a white
 * screen. Keyed by pathname so navigating away resets it. */

class Boundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    // Console only — DevAtlas has no error-reporting backend, and
    // inventing one is out of scope. The message stays visible.
    console.error("DevAtlas page error:", error);
  }

  render() {
    if (this.state.error) {
      return (
        <div
          role="alert"
          className="rounded-lg border border-line bg-raised p-6"
        >
          <h2 className="text-base font-medium text-ink">
            This page hit an error
          </h2>
          <p className="mt-2 text-sm text-muted">
            {this.state.error.message || "Something went wrong while rendering."}
          </p>
          <p className="mt-1 text-sm text-muted">
            Your data is safe — this is a display failure, not a data
            loss. Reloading usually fixes it (a stale chunk after a
            deploy is the common cause).
          </p>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-white hover:bg-accent-bright focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none"
            >
              Reload page
            </button>
            <Link
              to="/"
              className="rounded-md border border-line bg-white/[0.03] px-4 py-2 text-sm font-medium text-ink hover:bg-white/[0.06] focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none"
            >
              Back to overview
            </Link>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function ErrorBoundary({ children }: { children: ReactNode }) {
  const location = useLocation();
  return <Boundary key={location.pathname}>{children}</Boundary>;
}
