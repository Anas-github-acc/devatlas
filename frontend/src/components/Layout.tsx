/* App shell (redesign round 2, round 6: collapsible sidebar + NavUser)
 * — a proper admin-dashboard shell: a fixed left sidebar on desktop
 * (logo, nav, search, owner + Sign out at the bottom), collapsing to
 * the existing top header on mobile. Nav icons are plain inline SVG
 * strokes, never emoji. Projects and Incidents point at honest pages
 * — Projects is a real table since round 6; Incidents is still the
 * "coming in Batch 4" page, never a dead link that pretends to work.
 * Round 6: the sidebar collapses to a 64px icon rail (the choice
 * persists in localStorage) and the footer is a NavUser — an initials
 * avatar (no photo from Khalid yet), the owner email, and Sign out. */
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { Suspense, lazy, useEffect, useState } from "react";
import { useAuth } from "../lib/auth.tsx";
import { incidentsApi } from "../lib/client.ts";
import { Counter } from "@/components/base/badges/counter";
import { Toaster } from "@/components/base/toast/toast";
/* Batch 8: the palette (framer-motion included) loads on first
 * open intent instead of riding in the entry chunk. */
const CommandPalette = lazy(() => import("./CommandPalette.tsx"));

function sidebarNavClass({ isActive }: { isActive: boolean }, collapsed: boolean) {
  return `flex items-center gap-3 rounded-md border-l-2 px-3 py-2 text-sm ${
    collapsed ? "justify-center px-2" : ""
  } ${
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

function IconActivity() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <path d="M1.5 8h3l1.8-4.5 2.7 8 1.8-3.5h3.7" strokeLinecap="round" strokeLinejoin="round" />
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

function IconSearch() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <circle cx="7" cy="7" r="5" />
      <path d="m11 11 3.5 3.5" strokeLinecap="round" />
    </svg>
  );
}

function IconCollapse({ collapsed }: { collapsed: boolean }) {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      {collapsed ? (
        <path d="M6 3.5 10.5 8 6 12.5" strokeLinecap="round" strokeLinejoin="round" />
      ) : (
        <path d="M10 3.5 5.5 8 10 12.5" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

function IconSignOut() {
  return (
    <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
      <path d="M6 2.5h-2.5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1H6" strokeLinecap="round" />
      <path d="M10.5 11.5 13.5 8l-3-3.5M13.5 8h-8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* Initials avatar — the NavUser footer. Khalid has not given a photo
 * yet, so the avatar is his initial (never an invented or fetched
 * picture); the photo swaps in here when he sends one. */
function Avatar({ email, size }: { email?: string; size: "md" | "sm" }) {
  const initial = (email?.trim().charAt(0) ?? "?").toUpperCase() || "?";
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-full bg-accent font-semibold text-accent-ink ${
        size === "md" ? "h-8 w-8 text-sm" : "h-7 w-7 text-xs"
      }`}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(
    () =>
      typeof localStorage !== "undefined" &&
      localStorage.getItem("devatlas-sidebar-collapsed") === "1",
  );

  /* Batch 4: live incident badge. Polls the summary every 60 s and
   * refreshes immediately when the Incidents page acts (it fires
   * devatlas:incidents-changed). Failures stay silent — a badge
   * must never break the shell. */
  const [incidentBadge, setIncidentBadge] = useState<{
    active: number;
    down: number;
  }>({ active: 0, down: 0 });

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      incidentsApi
        .summary()
        .then((s) => {
          if (alive) setIncidentBadge({ active: s.active, down: s.down_now });
        })
        .catch(() => undefined);
    };
    refresh();
    const t = setInterval(refresh, 60_000);
    window.addEventListener("devatlas:incidents-changed", refresh);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener("devatlas:incidents-changed", refresh);
    };
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((v) => {
      localStorage.setItem("devatlas-sidebar-collapsed", v ? "0" : "1");
      return !v;
    });
  };

  const [paletteMounted, setPaletteMounted] = useState(false);

  /* First open: mount the lazy palette and leave a flag it reads
   * on mount — a timed dispatch would race the chunk load and
   * lose the open (found in Batch 8 verification). Later opens
   * use the event, whose listener exists by then. */
  const openPalette = () => {
    if (!paletteMounted) {
      (window as unknown as Record<string, unknown>).__devatlasPalettePending =
        true;
      setPaletteMounted(true);
      return;
    }
    window.dispatchEvent(new Event("devatlas:open-palette"));
  };

  /* Warm the palette chunk on hover/focus so the first open is
   * instant, without paying for it on first paint. */
  const preloadPalette = () => {
    void import("./CommandPalette.tsx");
  };

  /* Cmd/Ctrl+K before the palette has ever mounted: mount it and
   * open once its listeners attach. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        if (!paletteMounted) {
          e.preventDefault();
          openPalette();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // openPalette is stable enough for this listener's lifetime:
    // it only reads paletteMounted, which is the dep that
    // re-attaches the listener.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paletteMounted]);

  const handleLogout = async () => {
    await logout();
    navigate("/auth/login");
  };

  /* Round 7: Monitor / Manage section labels — the deep-think kept
   * 4 items (Activity and Deploys were considered and rejected: no
   * event model exists, the rail already covers latest activity, 0
   * deploy rows), so the labels make the four read organised instead
   * of sparse. Hidden on the collapsed rail (icons only). */
  const navSections = [
    {
      label: "Monitor",
      items: [
        { to: "/", label: "Overview", end: true, icon: <IconGrid /> },
        { to: "/projects", label: "Projects", end: false, icon: <IconFolder /> },
        { to: "/incidents", label: "Incidents", end: false, icon: <IconAlert /> },
      { to: "/activity", label: "Activity", end: false, icon: <IconActivity /> },
      ],
    },
    {
      label: "Manage",
      items: [
        { to: "/settings", label: "Settings", end: false, icon: <IconGear /> },
      ],
    },
  ];

  return (
    <div className={`min-h-screen bg-navy text-ink ${collapsed ? "lg:pl-16" : "lg:pl-64"}`}>
      {/* Desktop left sidebar — the advanced-dashboard shell Khalid
          asked for ("left side bar koi"). Hidden below lg. Round 5:
          the sidebar is the app background itself with a 1px border
          edge (the round-4 darker #010409 is gone — the audit found
          two near-black bases fighting). Round 6: collapsible to a
          64px icon rail + NavUser footer with an initials avatar. */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 hidden flex-col border-r border-border bg-app lg:flex ${
          collapsed ? "w-16" : "w-64"
        }`}
      >
        <Link
          to="/"
          className={`flex items-center gap-2 px-5 pt-5 pb-4 ${
            collapsed ? "justify-center px-0" : ""
          }`}
          title={collapsed ? "DevAtlas" : undefined}
        >
          <img src="/logo.svg" alt="DevAtlas logo" className="h-9 w-9" />
          {collapsed ? null : (
            <span className="text-lg font-semibold tracking-tight text-ink">
              DevAtlas
            </span>
          )}
        </Link>
        <nav className="flex flex-col gap-1 px-3" aria-label="Main">
          {navSections.map((section) => (
            <div key={section.label}>
              {collapsed ? null : (
                <p className="px-3 pb-1 pt-3 text-[10px] font-semibold uppercase tracking-[0.12em] text-faint">
                  {section.label}
                </p>
              )}
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  title={collapsed ? item.label : undefined}
                  className={(props) => sidebarNavClass(props, collapsed)}
                >
                  <span className="relative shrink-0">
                    {item.icon}
                    {collapsed &&
                    item.to === "/incidents" &&
                    incidentBadge.active > 0 ? (
                      <span
                        className={`absolute -top-1 -right-1 size-2 rounded-full ${
                          incidentBadge.down > 0
                            ? "bg-text-error-primary"
                            : "bg-state-warning-text"
                        }`}
                        aria-hidden="true"
                      />
                    ) : null}
                  </span>
                  {collapsed ? null : item.label}
                  {!collapsed &&
                  item.to === "/incidents" &&
                  incidentBadge.active > 0 ? (
                    <Counter
                      className={`ml-auto ${
                        incidentBadge.down > 0
                          ? "bg-notification-error-background text-notification-error-foreground"
                          : "bg-state-warning-base text-state-warning-text"
                      }`}
                      aria-label={`${incidentBadge.active} active incidents`}
                    >
                      {incidentBadge.active}
                    </Counter>
                  ) : null}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="mt-4 px-3">
          <button
            type="button"
            onClick={openPalette}
            onMouseEnter={preloadPalette}
            onFocus={preloadPalette}
            title={collapsed ? "Search (Ctrl+K)" : undefined}
            className={`flex w-full items-center gap-3 rounded-md border border-line bg-white/[0.03] px-3 py-2 text-sm text-muted hover:bg-white/[0.06] hover:text-ink ${
              collapsed ? "justify-center px-2" : ""
            }`}
          >
            <IconSearch />
            {collapsed ? null : (
              <>
                <span className="flex-1 text-left">Search</span>
                <kbd className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[11px] text-muted">
                  ⌘K
                </kbd>
              </>
            )}
          </button>
        </div>
        <button
          type="button"
          onClick={toggleCollapsed}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!collapsed}
          className={`mt-4 flex items-center gap-3 rounded-md px-3 py-2 text-sm text-muted hover:bg-panel-2 hover:text-ink ${
            collapsed ? "mx-3 justify-center px-2" : "mx-3"
          }`}
        >
          <IconCollapse collapsed={collapsed} />
          {collapsed ? null : "Collapse sidebar"}
        </button>
        {/* NavUser footer — avatar + email + Sign out. */}
        <div className="mt-auto border-t border-line px-3 py-4">
          {collapsed ? (
            <div className="flex flex-col items-center gap-3">
              <span title={user?.email}>
                <Avatar email={user?.email} size="sm" />
              </span>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
                className="rounded-md border border-line bg-transparent p-2 text-ink hover:bg-white/[0.05]"
              >
                <IconSignOut />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3 px-2">
              <Avatar email={user?.email} size="md" />
              <p
                className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted"
                title={user?.email}
              >
                {user?.email}
              </p>
              <button
                type="button"
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
                className="shrink-0 rounded-md border border-line bg-transparent p-2 text-ink hover:bg-white/[0.05]"
              >
                <IconSignOut />
              </button>
            </div>
          )}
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
            <NavLink to="/incidents" className={(p) => `${topNavClass(p)} whitespace-nowrap`}>
              Incidents
              {incidentBadge.active > 0 ? (
                <Counter
                  className={`ml-1.5 ${
                    incidentBadge.down > 0
                      ? "bg-notification-error-background text-notification-error-foreground"
                      : "bg-state-warning-base text-state-warning-text"
                  }`}
                  aria-label={`${incidentBadge.active} active incidents`}
                >
                  {incidentBadge.active}
                </Counter>
              ) : null}
            </NavLink>
            <NavLink to="/activity" className={topNavClass}>
            Activity
          </NavLink>
          <NavLink to="/settings" className={topNavClass}>
              Settings
            </NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <button
              type="button"
              onClick={openPalette}
              onMouseEnter={preloadPalette}
              onFocus={preloadPalette}
              title="Search (Ctrl+K)"
              aria-label="Search"
              className="rounded-md border border-line bg-transparent p-2 text-ink hover:bg-white/[0.05]"
            >
              <IconSearch />
            </button>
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
      {paletteMounted ? (
        <Suspense fallback={null}>
          <CommandPalette />
        </Suspense>
      ) : null}
      <Toaster position="bottom-right" />
    </div>
  );
}
