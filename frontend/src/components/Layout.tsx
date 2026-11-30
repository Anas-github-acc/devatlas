import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth.tsx";

function navClass({ isActive }: { isActive: boolean }) {
  return `rounded-md px-3 py-2 text-sm ${
    isActive ? "bg-panel-2 text-ink" : "text-muted hover:text-ink"
  }`;
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/auth/login");
  };

  return (
    <div className="min-h-screen bg-navy text-ink">
      <header className="border-b border-line">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
          <Link to="/" className="flex shrink-0 items-center gap-2">
            <img src="/logo.svg" alt="DevAtlas logo" className="h-8 w-8" />
            <span className="hidden text-lg font-semibold tracking-tight sm:inline">
              DevAtlas
            </span>
          </Link>
          <nav className="flex items-center gap-1">
            <NavLink to="/" end className={navClass}>
              Overview
            </NavLink>
            <NavLink to="/settings" className={navClass}>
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
              className="whitespace-nowrap rounded-md border border-line bg-panel px-3 py-1.5 text-sm text-ink hover:bg-panel-2"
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
