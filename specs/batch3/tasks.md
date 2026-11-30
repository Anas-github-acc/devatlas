# DevAtlas — Batch 3: Overview UI — tasks

## What was built

- `GET /api/v1/projects/overview` (backend, auth-required read):
  every non-archived project with latest check, 24 h uptime,
  consecutive failures and check URL, plus summary
  `{total, live, warning, down, unverified}`. Reuses
  `poller.latest_check` / `poller.uptime` /
  `poller.consecutive_failures` / `poller.check_url_for` — no new
  polling logic, no new tables, no migration. Registered before
  the `/{project_id}` routes so "overview" is never read as an id.
- Frontend Overview rework (all data from the overview endpoint):
  summary header (headline + 4 stat tiles with count-up numbers +
  "Updated <relative>"), live-status cards sorted down-first with
  a red border on down cards, response time / 24 h uptime / last
  checked on every card, stale indicator, quick-view modal
  (blur backdrop + scale from centre, recent checks + Check now).
- Status colour language (plan §6): green live, yellow slow /
  cold-start, red down, grey unverified / no data.
- Motion (FleetFlow style, GPU-cheap only): staggered card
  entrance (opacity + translate + small rotateX inside a
  perspective container), count-up summary numbers, CSS 3D hover
  tilt, modal blur/scale. Transform/opacity only; no three.js /
  WebGL. `prefers-reduced-motion` disables stagger/count-up/tilt
  (values appear instantly).
- Stale indicator (honest definition): stale = no check row in
  the last 24 h (including never checked). "Last checked" comes
  from `latest_check.checked_at`. Never-checked cards show
  "No checks yet" instead of a fake date. The indicator does NOT
  claim project activity (commits/deploys) — that signal arrives
  with Batch 5's GitHub sync, when the indicator is re-pointed.
- `backend/tests/test_batch3.py` (overview endpoint) +
  `backend/scripts/probe_batch3.py` (live probe vs Neon).

## Git note

- The keep-alive workflow commit ea03f19 (Batch 2, local-only —
  token lacks workflow scope) was saved aside on branch
  `keep-alive-local` and main was reset to e84811a BEFORE Batch 3
  work, so the Batch 3 push does not carry the workflow file.
  Do NOT delete the branch; the workflow pushes once the token
  gains workflow scope (after the Batch 8 Render deploy it also
  needs DEVATLAS_API_URL set as a repo variable).

## Verification (DONE 2026-11-30 ~23:00, laptop)

- [x] `pytest tests/ -q` on the laptop: **49 passed** (Batch 1 21 +
  Batch 2 22 + Batch 3 6 — incl. the UTC regression test below).
- [x] `npm run build` green (tsc + vite, 458 modules, JS 457.00 kB).
- [x] `scripts/probe_batch3.py` **PASSED (0 failures)** vs live
  backend + Neon: overview = 10 projects, summary live 4 /
  warning 1 / down 2 / unverified 3 (DOVIRA was "slow" at 5.1 s
  this run — the warning bucket is real), per-project /status +
  /uptime match overview, 3 Unverified stay honest.
- [x] CDP screenshots (logged in as owner, real data,
  **0 console errors** each): 390 px mobile + 1440 px desktop +
  reduced-motion mobile + quick-view modal (desktop). All 10
  statuses on the mobile first screen (summary 4/1/2/3 + first
  down card); down cards first with red borders; stale indicator
  on never-checked cards; modal opens with blur backdrop + scale,
  recent checks + Check now + Open site + Open full details.
  Shots on the laptop: `shots/batch3-overview-390.png`,
  `shots/batch3-overview-1440.png`,
  `shots/batch3-overview-390-reduced.png`,
  `shots/batch3-modal-1440.png`. VM copies:
  `~/workspace/devatlas-batch3-shots/`.
- [x] Reduced-motion screenshot: layout identical to the normal
  one (values appear instantly, no stagger) — the shot script
  gained a `REDUCED_MOTION=1` env flag for this.
- [x] Batch 1 + 2 intact: login, CRUD, poller, all earlier tests
  pass; frontend 200, backend health 200 (alembic 0002).
- [x] Commit + push to github.com/Khalid635/devatlas (see below).

## Fixes found during visual verification (all in this batch)

- **Timezone bug (real, fixed):** `checked_at` was serialized as
  a bare naive ISO string; browsers parse that as LOCAL time, so
  Dhaka showed "Last checked 6 h ago" for a minutes-old check
  (and the stale logic was 6 h off). Fix: `_iso_utc()` in
  `backend/app/main.py` — naive datetimes get an explicit "Z";
  all four check endpoints flow through `_check_out`, so one fix
  covers overview / status / checks / check-now. Regression test
  `test_overview_checked_at_carries_utc_offset` added (6th
  Batch 3 test). Live probe now shows `...T16:51:34.730824Z`
  and the UI reads "3 min ago".
- **Duplicate "Unverified" badges (fixed):** never-checked cards
  showed a grey live "Unverified" AND an amber verified
  "Unverified". The verified badge is now hidden when the live
  status is already "unverified" (ProjectCard + ProjectModal).
- **Mobile header truncation (fixed, Batch 1 layout):** at 390 px
  the "DevAtlas" wordmark was squeezed to "DevAtla". The
  wordmark is now hidden below the `sm` breakpoint (logo stays),
  Sign out is `whitespace-nowrap`. Desktop header unchanged.
- **Backend restart lesson:** `Start-Process` from an SSH
  session dies with the session (the first restart attempt died
  before the probe). The working spawn is WMI
  `Invoke-CimMethod Win32_Process.Create` (PID 4116 this run);
  it survives SSH disconnects. When restarting, kill BOTH the
  uvicorn parent python AND the server child (taskkill /F
  /PID <parent> /PID <child>), and never use `timeout` inside an
  SSH command (it refuses redirected stdin — use PowerShell
  `Start-Sleep`).

## Not in this batch (still open)

- Incidents auto-open/close + banner (Batch 4). Integrations
  (Batch 5 — incl. GitHub sync, when the stale indicator gets
  its real last-activity signal). Detail page graph + activity
  timeline (Batch 6). Local agent (Batch 7). Resend email
  (Batch 8 — mail stays dev-outbox). AI features (later batch).
  Deploy to Vercel/Render (Batch 8).
