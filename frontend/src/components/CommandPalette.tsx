/* Command palette (redesign round 6) — Cmd/Ctrl+K anywhere in the app.
 * Custom lightweight implementation (no new dependency; the template
 * consensus `cmdk` is Next-flavoured). Actions: jump to a project,
 * run check-now on a project, navigate to Overview / Projects /
 * Incidents / Settings, add a project. The project list comes from
 * `GET /projects` (lightweight — no check rows), fetched when the
 * palette opens. Check-now results are shown as a notice and the
 * Overview is asked to refresh via the `devatlas:refresh` window
 * event, so the palette never has to know which page is open.
 * Check-now is rate-limited server-side (30/hour/user); a limit hit
 * shows the server's message honestly, never a fake success. */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import {
  ApiError,
  projectsApi,
  type Project,
} from "../lib/client.ts";
import { formatResponseMs } from "../lib/status.ts";

interface Item {
  key: string;
  section: string;
  label: string;
  hint?: string;
  run: () => void | Promise<void>;
}

const ACTIONS: Array<{
  label: string;
  hint: string;
  to: string;
}> = [
  { label: "Go to Overview", hint: "Dashboard", to: "/" },
  { label: "Go to Projects", hint: "Table", to: "/projects" },
  { label: "Go to Activity", hint: "Timeline", to: "/activity" },
  { label: "Go to Incidents", hint: "Open incidents", to: "/incidents" },
  { label: "Go to Settings", hint: "Integrations", to: "/settings" },
  { label: "Add project", hint: "New project", to: "/projects/new" },
];

export default function CommandPalette() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [checkingId, setCheckingId] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setNotice(null);
    setSelected(0);
  }, []);

  /* Global open/close: Cmd/Ctrl+K toggles, Esc closes. The sidebar
   * "Search" button opens it through the same event, so there is one
   * path in. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
        return;
      }
      if (e.key === "Escape" && open) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);

  useEffect(() => {
    const onOpen = () => setOpen(true);
    window.addEventListener("devatlas:open-palette", onOpen);
    /* Batch 8 lazy mount: the first open intent arrives before
     * this component exists, so Layout leaves a flag instead of
     * racing an event against the chunk load. */
    const w = window as unknown as Record<string, unknown>;
    if (w.__devatlasPalettePending) {
      w.__devatlasPalettePending = false;
      setOpen(true);
    }
    return () => window.removeEventListener("devatlas:open-palette", onOpen);
  }, []);

  /* Fetch the project list when the palette opens (once per session
   * is enough — the list only changes when a project is added). */
  useEffect(() => {
    if (!open || projects !== null) return;
    setLoading(true);
    projectsApi
      .list()
      .then(setProjects)
      .catch(() => setProjects([]))
      .finally(() => setLoading(false));
  }, [open, projects]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open ]);

  const runCheckNow = useCallback(async (project: Project) => {
    setCheckingId(project.id);
    setNotice(null);
    try {
      const res = await projectsApi.checkNow(project.id);
      if (res.ok && res.check) {
        setNotice(
          `${project.name}: ${res.check.result} · ${formatResponseMs(res.check.response_ms)} — just now`,
        );
      } else {
        setNotice(`${project.name}: ${res.detail ?? "check did not run"}`);
      }
      /* The Overview reloads its data, so the new check shows up
       * wherever the user is looking. */
      window.dispatchEvent(new Event("devatlas:refresh"));
    } catch (err) {
      setNotice(
        `${project.name}: ${
          err instanceof ApiError ? err.message : "check-now failed"
        }`,
      );
    } finally {
      setCheckingId(null);
    }
  }, []);

  const items = useMemo<Item[]>(() => {
    const q = query.trim().toLowerCase();
    const match = (s: string) => q === "" || s.toLowerCase().includes(q);
    const out: Item[] = [];
    for (const a of ACTIONS) {
      if (!match(a.label) && !match(a.hint)) continue;
      out.push({
        key: `action:${a.to}`,
        section: "Actions",
        label: a.label,
        hint: a.hint,
        run: () => {
          navigate(a.to);
          close();
        },
      });
    }
    for (const p of projects ?? []) {
      if (!match(p.name)) continue;
      out.push({
        key: `open:${p.id}`,
        section: "Projects",
        label: `Open ${p.name}`,
        hint: p.type,
        run: () => {
          navigate(`/projects/${p.id}`);
          close();
        },
      });
      out.push({
        key: `check:${p.id}`,
        section: "Projects",
        label: `Check now: ${p.name}`,
        hint: checkingId === p.id ? "Checking…" : "Run one check",
        run: () => void runCheckNow(p),
      });
    }
    return out;
  }, [query, projects, navigate, close, runCheckNow, checkingId]);

  const clampedSelected = items.length === 0 ? 0 : Math.min(selected, items.length - 1);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelected((s) => Math.min(s + 1, items.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelected((s) => Math.max(s - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = items[clampedSelected];
      if (item) void item.run();
    }
  };

  let lastSection = "";
  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[5px]"
          onClick={close}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: -8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -8 }}
            transition={{ duration: 0.15, ease: "easeOut" }}
            className="mx-auto mt-[15vh] w-[calc(100%-2rem)] max-w-lg overflow-hidden rounded-xl border border-line bg-card shadow-2xl"
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-line px-4 py-3">
              <svg viewBox="0 0 16 16" className="h-4 w-4 shrink-0 text-muted" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true">
                <circle cx="7" cy="7" r="5" />
                <path d="m11 11 3.5 3.5" strokeLinecap="round" />
              </svg>
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelected(0);
                }}
                onKeyDown={onKeyDown}
                placeholder="Search projects and actions…"
                aria-label="Search projects and actions"
                className="w-full bg-transparent text-sm text-ink outline-none placeholder:text-muted"
              />
              <kbd className="rounded border border-line bg-panel-2 px-1.5 py-0.5 font-mono text-[11px] text-muted">
                ESC
              </kbd>
            </div>
            <ul
              className="max-h-80 overflow-y-auto py-2"
              role="listbox"
              aria-label="Results"
            >
              {loading ? (
                <li className="px-4 py-3 text-sm text-muted">Loading projects…</li>
              ) : items.length === 0 ? (
                <li className="px-4 py-3 text-sm text-muted">
                  {query.trim() === ""
                    ? "No projects yet"
                    : `No matches for “${query.trim()}”`}
                </li>
              ) : (
                items.map((item, i) => {
                  const header =
                    item.section !== lastSection ? item.section : null;
                  lastSection = item.section;
                  return (
                    <li key={item.key}>
                      {header ? (
                        <p className="px-4 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                          {header}
                        </p>
                      ) : null}
                      <button
                        type="button"
                        role="option"
                        aria-selected={i === clampedSelected}
                        onMouseEnter={() => setSelected(i)}
                        onClick={() => void item.run()}
                        className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm ${
                          i === clampedSelected
                            ? "bg-panel-2 text-ink"
                            : "text-body"
                        }`}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {item.label}
                        </span>
                        {item.hint ? (
                          <span className="shrink-0 font-mono text-xs text-muted">
                            {item.hint}
                          </span>
                        ) : null}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
            <div className="flex items-center justify-between border-t border-line px-4 py-2">
              <p className="truncate font-mono text-[11px] text-muted">
                {notice ?? "↑↓ navigate · ↵ select · esc close"}
              </p>
              <p className="shrink-0 font-mono text-[11px] text-muted">⌘K</p>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
