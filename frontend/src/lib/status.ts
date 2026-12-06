/* Status display language (Batch 3) — one colour language everywhere,
 * per plan §6: green = live, yellow = slow / cold-starting,
 * red = down, grey = unverified / no data yet. All values come from
 * the Batch 2 poller; nothing here invents a status.
 */
import type { CheckRow, ProjectStatus } from "./client.ts";

export type DisplayStatusKey =
  | "live"
  | "warning"
  | "down"
  | "unverified"
  | "nodata"
  | "no_live_url"
  | "local_only"
  | "laptop_off";

export interface DisplayStatus {
  key: DisplayStatusKey;
  label: string;
  /** Tailwind classes for the status dot. */
  dot: string;
  /** Tailwind classes for the status badge. */
  badge: string;
  /** Sort rank for the Overview grid: down first. */
  rank: number;
}

const META: Record<DisplayStatusKey, DisplayStatus> = {
  live: {
    key: "live",
    label: "Live",
    dot: "bg-emerald-400",
    badge:
      "border border-emerald-900 bg-emerald-950 text-emerald-300",
    rank: 2,
  },
  warning: {
    key: "warning",
    label: "Slow",
    dot: "bg-amber-400",
    badge: "border border-amber-900 bg-amber-950 text-amber-300",
    rank: 1,
  },
  down: {
    key: "down",
    label: "Down",
    dot: "bg-red-400",
    badge: "border border-red-900 bg-red-950 text-red-300",
    rank: 0,
  },
  unverified: {
    key: "unverified",
    label: "Unverified",
    dot: "bg-slate-400",
    badge: "border border-line bg-panel-2 text-muted",
    rank: 3,
  },
  nodata: {
    key: "nodata",
    label: "No checks yet",
    dot: "bg-slate-400",
    badge: "border border-line bg-panel-2 text-muted",
    rank: 3,
  },
  /* Round 5 — the audit's status-model fix. "Unverified" was the
   * wrong word twice over: a project with no URL was never
   * checkable ("No live URL"), and a laptop-only project is not
   * down just because its local process is off ("Local only").
   * Both are grey, always with a label — never colour alone. */
  no_live_url: {
    key: "no_live_url",
    label: "No live URL",
    dot: "bg-slate-400",
    badge: "border border-line bg-panel-2 text-muted",
    rank: 3,
  },
  local_only: {
    key: "local_only",
    label: "Local only",
    dot: "bg-slate-400",
    badge: "border border-line bg-panel-2 text-muted",
    rank: 3,
  },
  /* Batch 7: an agent-monitored project whose agent has gone
   * silent. The laptop is off — grey, never red. The last check
   * is history, not current truth. */
  laptop_off: {
    key: "laptop_off",
    label: "Laptop off",
    dot: "bg-slate-500",
    badge: "border border-line bg-panel-2 text-muted",
    rank: 3,
  },
};

export function displayStatus(ps: ProjectStatus): DisplayStatus {
  /* Batch 8: flap-damping. When the backend sends a confirmed
   * group, the badge follows it (it matches the overview bucket)
   * instead of the single latest check — one 2.1 s answer no
   * longer flips a badge to Slow. A stale agent still wins:
   * "laptop off" is about knowledge, not the last measurement. */
  const confirmed = ps.confirmed_group;
  const confirmedStatus = (): DisplayStatus | null => {
    if (!confirmed) return null;
    if (confirmed === "ok") return META.live;
    if (confirmed === "slow") return { ...META.warning, label: "Slow" };
    return META.down;
  };
  /* Batch 7: agent-monitored projects first. A stale agent means
   * "laptop off" whatever the last check said; a fresh agent's
   * latest check speaks like any poller check. */
  if (ps.local) {
    if (ps.local.agent_stale) {
      return META.laptop_off;
    }
    const damped = confirmedStatus();
    if (damped) return damped;
    const latest = ps.latest_check;
    if (latest === null) {
      return { ...META.local_only, label: "Local · waiting" };
    }
    switch (latest.result) {
      case "up":
        return META.live;
      case "slow":
        return { ...META.warning, label: "Slow" };
      case "cold-start":
        return { ...META.warning, label: "Cold start" };
      case "down":
        return META.down;
      default:
        return META.nodata;
    }
  }
  /* Local-only first: old failed rows may still sit in the table
   * (history is history), but they must not drive the badge. A
   * project with no check URL at all is "No live URL" even if an
   * old check row exists (e.g. the URL was removed later). */
  if (ps.project.local_only) {
    return META.local_only;
  }
  if (ps.check_url === null) {
    return META.no_live_url;
  }
  const latest = ps.latest_check;
  if (latest === null) {
    return ps.project.verified ? META.nodata : META.unverified;
  }
  const damped = confirmedStatus();
  if (damped) return damped;
  switch (latest.result) {
    case "up":
      return META.live;
    case "slow":
      return { ...META.warning, label: "Slow" };
    case "cold-start":
      return { ...META.warning, label: "Cold start" };
    case "down":
      return META.down;
    default:
      return META.nodata;
  }
}

/* Stale = no check row in the last 24 h (including never checked).
 * Derived from real poller data at render time, never stored. The
 * indicator does NOT claim project activity (commits/deploys) —
 * that signal arrives with Batch 5's GitHub sync. */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export function isStale(ps: ProjectStatus, now = Date.now()): boolean {
  const at = ps.latest_check?.checked_at;
  if (!at) return true;
  // checked_at arrives with an explicit UTC offset ("Z") from the
  // API (Batch 3 fix) — new Date() then parses it as UTC, not as
  // the viewer's local time.
  return now - new Date(at).getTime() > STALE_AFTER_MS;
}

export function formatRelative(iso: string | null, now = Date.now()): string {
  if (!iso) return "Never";
  const diff = now - new Date(iso).getTime();
  if (diff < 0) return "just now";
  if (diff < 60 * 1000) return "just now";
  if (diff < 60 * 60 * 1000) {
    const m = Math.floor(diff / (60 * 1000));
    return `${m} min ago`;
  }
  if (diff < 24 * 60 * 60 * 1000) {
    const h = Math.floor(diff / (60 * 60 * 1000));
    return `${h} h ago`;
  }
  const d = Math.floor(diff / (24 * 60 * 60 * 1000));
  return `${d} d ago`;
}

export function formatResponseMs(ms: number | null): string {
  if (ms === null || ms === undefined) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)} s`;
  return `${ms} ms`;
}

export function formatUptime(pct: number | null): string {
  if (pct === null || pct === undefined) return "—";
  return `${pct.toFixed(1)}%`;
}

export function formatCheck(check: CheckRow): string {
  return `${check.result} · ${formatResponseMs(check.response_ms)} · ${formatRelative(check.checked_at)}`;
}

/* Incident display language (Batch 4) — same colour discipline as
 * project status: red only for down, amber only for slow, indigo
 * only for interaction. Labels always accompany colour. */
import type { IncidentKind, IncidentStatus } from "./client.ts";

export interface IncidentKindMeta {
  label: string;
  /** BoardUI Chip colour for the kind tag. */
  chip: "rose" | "yellow";
  /** Classes for the status icon disc. */
  disc: string;
  /** Severity bar at the card's left edge. */
  bar: string;
  /** Faint severity wash fading in from the left edge. */
  wash: string;
}

export const INCIDENT_KIND: Record<IncidentKind, IncidentKindMeta> = {
  down: {
    label: "Down",
    chip: "rose",
    disc: "bg-notification-error-background text-notification-error-foreground",
    bar: "bg-state-error-text",
    wash: "from-state-error-base",
  },
  slow: {
    label: "Slow",
    chip: "yellow",
    disc: "bg-state-warning-base text-state-warning-text",
    bar: "bg-state-warning-text",
    wash: "from-state-warning-base",
  },
};

export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = {
  open: "Open",
  acknowledged: "Acknowledged",
  resolved: "Resolved",
};

/** "2 h 14 m" / "14 m 05 s" / "45 s" — compact, for tables + stats. */
export function formatDuration(totalS: number | null): string {
  if (totalS === null || totalS === undefined) return "—";
  const s = Math.max(0, Math.floor(totalS));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d} d ${h} h`;
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")} m`;
  if (m > 0) return `${m} m ${String(sec).padStart(2, "0")} s`;
  return `${sec} s`;
}

/** "2:14:33" — the ticking clock on active incident cards. */
export function formatDurationClock(totalS: number): string {
  const s = Math.max(0, Math.floor(totalS));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  if (d > 0) return `${d}d ${h}:${mm}:${ss}`;
  return `${h}:${mm}:${ss}`;
}

/** Live duration of an active incident at `nowMs`. */
export function liveDurationS(startedAtIso: string, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - new Date(startedAtIso).getTime()) / 1000));
}
