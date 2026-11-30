/* App shell (redesign round 2) — a proper admin-dashboard shell:
 * a fixed left sidebar on desktop (logo, nav, owner + Sign out at
 * the bottom), collapsing to the existing top header on mobile.
 * Nav icons are plain inline SVG strokes, never emoji. Projects and
 * Incidents point at honest "coming in Batch 6 / Batch 4" pages —
 * never a dead link that pretends to work. */
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth.tsx";

function sidebarNavClass({ isActive }: { isActive: boolean }) {
  return `flex items-center gap-3 rounded-md border-l-2 px-3 py-2 text-sm ${
    isActive
      ? "border-accent bg-indigo-400/10 font-medium text-indigo-300"
      : "border-transparent text-muted hover:bg-panel-2 hover:text-ink"
  }`;
}

function topNavClass({ isActive }: { isActive: boolean }) {
  return `rounded-md px-3 py-2 text-sm ${
    isActive ? "bg-panel-2 text-ink" : "text-muted hover:text-ink"
  }`;
}

function IconGrid() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <rect x="1.5" y="1.5" width="5.5" height="5.5" rx="1" />
      <rect x="9" y="1.5" width="5.5" height="5.5" rx="1" />
      <rect x="1.5" y="9" width="5.5" height="5.5" rx="1" />
      <rect x="9" y="9" width="5.5" height="5.5" rx="1" />
    </svg>
  );
}

function IconFolder() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <path d="M1.5 4.5a1 1 0 0 1 1-1h3l1.5 2h6.5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-9Z" strokeLinejoin="round" />
    </svg>
  );
}

function IconAlert() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <path d="M8 1.5 15 13.5H1L8 1.5Z" strokeLinejoin="round" />
      <path d="M8 6v3.5" strokeLinecap="round" />
      <circle cx="8" cy="11.8" r="0.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconGear() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <circle cx="8" cy="8" r="2.2" />
      <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4" strokeLinecap="round" />
    </svg>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/auth/login");
  };

  return (
    <div className="min-h-screen bg-navy text-ink lg:pl-64">
      {/* Desktop left sidebar — the advanced-dashboard shell Khalid
          asked for ("left side bar koi"). Hidden below lg. Round 3:
          the sidebar is one step DARKER than the canvas (Linear
          pattern) so the shell anchors the page instead of floating
          in the same navy as everything else. */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-line bg-sidebar lg:flex">
        <Link to="/" className="flex items-center gap-2 px-5 pt-5 pb-4">
          <img src="/logo.svg" alt="DevAtlas logo" className="h-9 w-9" />
          <span className="text-lg font-semibold tracking-tight text-ink">
            DevAtlas
          </span>
        </Link>
        <nav className="flex flex-col gap-1 px-3" aria-label="Main">
          <NavLink to="/" end className={sidebarNavClass}>
            <IconGrid />
            Overview
          </NavLink>
          <NavLink to="/projects" className={sidebarNavClass}>
            <IconFolder />
            Projects
          </NavLink>
          <NavLink to="/incidents" className={sidebarNavClass}>
            <IconAlert />
            Incidents
          </NavLink>
          <NavLink to="/settings" className={sidebarNavClass}>
            <IconGear />
            Settings
          </NavLink>
        </nav>
        <div className="mt-auto border-t border-line px-5 py-4">
          <p
            className="truncate font-mono text-[11px] text-muted"
            title={user?.email}
          >
            {user?.email}
          </p>
          <button
            type="button"
            onClick={handleLogout}
            className="mt-3 w-full rounded-md border border-line bg-transparent px-3 py-1.5 text-sm text-ink hover:bg-white/[0.05]"
          >
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile top header — the pre-sidebar header, unchanged in
          behaviour (wordmark hidden below sm, Sign out nowrap). */}
      <header className="border-b border-line lg:hidden">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
          <Link to="/" className="flex shrink-0 items-center gap-2">
            <img src="/logo.svg" alt="DevAtlas logo" className="h-8 w-8" />
            <span className="hidden text-lg font-semibold tracking-tight sm:inline">
              DevAtlas
            </span>
          </Link>
          <nav className="flex items-center gap-1">
            <NavLink to="/" end className={topNavClass}>
              Overview
            </NavLink>
            <NavLink to="/settings" className={topNavClass}>
              Settings
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-sm text-muted sm:block">
              {user?.email}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="whitespace-nowrap rounded-md border border-line bg-transparent px-3 py-1.5 text-sm text-ink hover:bg-white/[0.05]"
            >
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
      <footer className="border-t border-line py-4 text-center text-xs text-muted">
        DevAtlas v1 — monitoring only
      </footer>
    </div>
  );
}
