# Batch 4 — BoardUI foundation + Incidents

## Goal
Turn the status engine's raw checks into incidents Khalid can act on:
open automatically when a project fails, close on recovery, and a
finished Incidents surface to acknowledge, resolve, re-check, and
review history. Port the BoardUI design foundation (MIT free tier)
into the frontend as the component language for this and later
batches.

## Incident lifecycle (backend/app/incidents.py)
- **Open (down):** 2 consecutive `down` checks. One failure is noise
  (a blip, a deploy); two in a row is an outage.
- **Open (slow):** 3 consecutive `slow` checks (> 2 s threshold).
- **Escalate:** a slow incident whose project then fails twice
  becomes a down incident in place (`escalated_at` set) — one
  incident, not two.
- **Auto-resolve:** down incident resolves on `up`, `slow`, or
  `cold-start` (the project answers again); slow incident resolves
  on `up` or `cold-start` only (still slow = still degraded).
- **Acknowledge:** marks seen; auto-resolve still applies.
- **Manual resolve:** closes now; the engine will not reopen until
  a *new* qualifying run starts after the resolve time.
- `started_at` = first check of the qualifying run, so durations
  measure the outage, not the detection delay. All event times come
  from check rows, so history replay (backfill) is exact.
- Local-only projects never open incidents (round-5 doctrine: their
  failed checks are noise).

## API
- `GET /api/v1/incidents` — owner-scoped, active first; filters
  `status` (all/active/open/acknowledged/resolved), `project_id`,
  `limit` (1–200). Live duration for active incidents.
- `GET /api/v1/incidents/summary` — open/acknowledged/active,
  down-now, resolved 24 h / 7 d, opened 7 d, MTTR 7 d (null when
  nothing resolved — never a fake zero).
- `GET /api/v1/incidents/{id}` — detail + checks in the window.
- `POST /api/v1/incidents/{id}/acknowledge` — 409 if resolved.
- `POST /api/v1/incidents/{id}/resolve` — optional note (≤500
  chars, appended to summary); 409 if resolved.
- Security: auth + owner scoping (404, no oracle), CSRF via the
  global middleware, rate limits `incidents/mutate` 60/h and
  `incidents/read` 600/h per user, audit events on ack/resolve.

## Schema (migration 0004)
`incidents` gains `status` (open/acknowledged/resolved), `trigger`
(down/slow), `acknowledged_at/by`, `resolution`
(recovered/manual), `escalated_at`, plus a status index. Existing
rows backfill to resolved/recovered.

## BoardUI foundation port
- Copied as source (no CLI): theme tokens, typography utilities,
  table CSS, `cx`, and the component closure for Notification
  Center, Stat Cards, Table, Pagination, Segmented Control,
  Skeleton, Badge/Chip/Counter/StatusDot, Button, Toast +
  Notification, Tooltip, Avatar.
- Accent ramp rebranded to DevAtlas indigo (#5E6AD2 family); dark
  semantic tokens remapped to DevAtlas slate values (canvas
  #020617, card #0f172a, raised #1e293b, hairlines white/8–15);
  status tokens match the DevAtlas status set exactly.
- `@/` alias in Vite + tsconfig; deps added: react-aria-components,
  @remixicon/react, motion, tailwind-merge, @types/node (dev).
- `html.dark` always (DevAtlas is dark-only); DevAtlas `@theme`
  stays after the BoardUI imports and wins name clashes.

## Incidents page
- Header with live subline ("2 active · Canvix down"), BoardUI
  footer Stat Cards (Active / Resolved 24 h / Avg. resolution /
  Opened 7 d) with info hints.
- Segmented status filter (All/Active/Resolved with counts) +
  per-project filter chips.
- Active alerts: cards adapted from BoardUI's Notification Center
  language — severity bar + wash, status icon disc, kind/status
  chips, ticking mono duration, last-check context, actions
  Resolve / Acknowledge / Check now / Open project. Motion:
  fade + scale + blur entrances, reduced-motion guarded.
- History: BoardUI Table + TanStack (sortable Started/Duration,
  pagination, row → project). Designed empty states and skeletons.
- Toasts (BoardUI) on every action, including a live
  checking → result update for Check now.
- Sidebar: live incident Counter badge (red when a project is
  down, amber otherwise; dot when collapsed); mobile header gains
  an Incidents link with the same badge. Polls every 60 s and
  refreshes instantly after page actions.
- Page polls every 30 s (the poller tick); durations tick per
  second while anything is active.

## Verification
- Backend: 74 tests (60 → 74; 14 new in test_batch4.py covering
  lifecycle, escalation, manual-resolve guard, ack semantics,
  owner isolation, filters, check-now integration).
- Frontend build green; 0 console errors on Login / Overview /
  Incidents (desktop + 390 px).
- Live DB probe: backfill derived real incidents from history;
  UI probe drove a throwaway project open → acknowledge (click) →
  check-now recovery (click) → resolved/recovered, then cleaned up.
- Screenshots reviewed; one design iteration pass (severity bar +
  wash, footer stat cards, raised Acknowledge, indigo tile
  rebrand).

## Limits (v1)
- No daily-summary email yet (the old placeholder promised one;
  banner + history shipped, email is a later batch).
- No per-incident notes UI (the API accepts a resolve note).
- Incident detail (checks timeline) is API-only for now; the page
  shows last-check context instead.
- Slow threshold fixed at 3 consecutive slow checks; not yet
  per-project configurable.
