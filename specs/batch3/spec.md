# DevAtlas — Batch 3: Overview UI

## Goal
The page after login becomes a real dashboard: project cards with
LIVE status from the Batch 2 poller, one status colour language,
uptime display, mobile-first layout, and FleetFlow-style motion —
GPU-cheap only, never a 3D engine.

Plan reference: `~/workspace/your_files/mission-control-plan/mission-control-plan.pdf`
§6 (screens + design rules) + §10, Batch 3. Verification (plan):
"তোমার চোখে দেখে approve; ফোনে প্রথম screen-এই সব status" —
Khalid's eyes approve; on a phone every status is on the first
screen.

## Decisions applied (parent brief, 2026-11-30)
- Theme is DevAtlas navy #0F172A + blue #38BDF8 + white #F8FAFC
  (NOT the plan's teal — Khalid decided the DevAtlas theme on
  2026-11-30). Normal font (Inter/system), no AI look, no
  gradients, no emojis in the UI.
- Motion (voice call 2026-11-30 20:10, FINAL): whole site animated
  with a 3D look, but NO real 3D engine (no three.js / WebGL —
  Rung's hero proved the cost: Mobile was 51 with the animated
  hero, 93 after the static one). CSS 3D transforms
  (perspective/tilt/depth) + GPU-cheap motion (transform/opacity
  only) for the 3D feel, FleetFlow reel style: staggered card
  entrance, count-up numbers, blur/scale modals.
- Stale-project indicator (approved improvement): last-activity
  date on each card. GitHub sync (Batch 5) does not exist yet, so
  the only real activity signal is the poller's latest check:
  "Last checked" comes from `latest_check.checked_at`, and a card
  is flagged Stale when it has had NO check in the last 24 h
  (including never checked). When Batch 5 lands GitHub sync, the
  indicator is re-pointed at last commit/deploy — recorded in
  tasks.md, not built now.
- Check interval: 5 min default, Rung 2 min (unchanged from
  Batch 2).

## Scope — in
- Backend `GET /api/v1/projects/overview` (auth-required, read,
  unthrottled like the other reads): one call returning every
  non-archived project with its latest check, 24 h uptime,
  consecutive failures and check URL, plus a summary
  `{total, live, warning, down, unverified}`. It reuses
  `poller.latest_check` / `poller.uptime` /
  `poller.consecutive_failures` / `poller.check_url_for` — no new
  polling logic, no new tables, no migration.
- Frontend Overview rework (all data from the overview endpoint —
  never mock or fake values):
  - Summary header: headline ("All systems live" / "N down —
    needs attention" / "N unverified"), 4 stat tiles
    (Live / Warning / Down / Unverified) with count-up numbers,
    "Updated <relative>" from the newest check.
  - Cards with LIVE status: status dot + label, response time,
    24 h uptime % (null -> "—", never a fake 100), last checked
    (relative), stale indicator, Verified/Unverified badge.
  - Status colour language (plan §6, one language everywhere):
    green = live (up), yellow = slow / cold-starting,
    red = down, grey = unverified / no data yet.
  - Sort: down first, then warning (slow/cold-start), then live,
    then unverified / never-checked. Down cards get a red border.
  - Quick-view modal on card click: blur backdrop + scale from
    centre, live status + note (e.g. "Cold start — woke in
    18.5s"), 24 h uptime, consecutive failures, last 5 checks,
    Check now button (POST check-now, CSRF + rate limit), links
    to live site / repo / full details page. Esc, backdrop click
    and X close it. Existing Details links keep working.
  - Motion: staggered card entrance (opacity + translate +
    small rotateX inside a perspective container), count-up
    summary numbers, CSS 3D hover tilt (existing `.card-tilt`,
    kept subtle), modal blur/scale. Transform/opacity only —
    never width/height/top/left. `prefers-reduced-motion`:
    stagger/count-up/tilt off (values appear instantly).
  - Mobile: 1-column grid, summary tiles wrap, all statuses on
    the first screen at 390 px.
- Tests: `backend/tests/test_batch3.py` (overview endpoint:
  shape, summary counts, auth required, archived excluded,
  uptime null on empty window). Batch 1's 21 + Batch 2's 22
  tests must still pass. Frontend has no test harness (Batch 1);
  verification is `npm run build` green + CDP screenshots.
- Probe: `backend/scripts/probe_batch3.py` — login as owner,
  GET the overview endpoint live, assert the summary matches the
  real poller state (Rung up, n8n + Swift Logistics down).

## Scope — out (later batches)
- Incidents auto-open/close + banner (Batch 4). Vercel/Render/
  GitHub integrations incl. token encryption (Batch 5). Detail
  page response-time graph + activity timeline (Batch 6 — the
  detail page keeps its Batch 1 content, only the Overview's
  quick-view modal is new here). Local agent (Batch 7). Resend
  real email (Batch 8 — mail stays dev-outbox). AI features
  (later batch, noted only). Deploy to Vercel/Render (Batch 8).

## Stale indicator — honest definition
- "Last checked" = `latest_check.checked_at`, relative
  ("just now", "3 min ago", "2 h ago", "3 d ago").
- Stale = no check row in the last 24 h. Never checked (no URL /
  Unverified) shows "No checks yet" instead of a fake date.
- A passing check on a project flips it live again; staleness is
  derived from data at render time, never stored.
- The indicator does NOT claim project activity (commits/deploys)
  — that signal arrives with Batch 5's GitHub sync.

## Security notes
- The overview endpoint is a read: auth-required, owner-scoped,
  no mutation, no new rate limit (reads are unthrottled like the
  other Batch 1 reads). Check-now keeps its CSRF + 30/hour/user
  limit (Batch 2).
- No tokens/URLs with credentials in responses; check notes carry
  only timings and truncated transport errors (Batch 2 rule).

## Verification (Batch 3 done means ALL of these)
1. `pytest` green on the laptop (Batch 1 21 + Batch 2 22 +
   Batch 3 new), 0 failed.
2. `npm run build` green (tsc + vite).
3. Live probe: overview endpoint returns real statuses matching
   the poller (Rung up; n8n + Swift Logistics down; 3 Unverified
   show no check data, never fake numbers).
4. Visual: true 390 px mobile + 1440 px desktop CDP screenshots
   of the logged-in Overview with real data, 0 console errors;
   all 10 statuses visible on the mobile first screen; down
   cards first with a red border; stale indicator visible on
   never-checked cards.
5. Motion: cards stagger in, summary numbers count up, modal
   opens blur + scale; all transform/opacity only; reduced-motion
   path verified (no stagger, values appear instantly).
6. Batch 1 + 2 intact: login, CRUD, poller and all 43 earlier
   tests pass; frontend 200, backend health 200 (alembic 0002).
7. `git log` shows the Batch 3 commit(s); pushed to
   github.com/Khalid635/devatlas (main reset to e84811a first;
   keep-alive workflow stays on branch `keep-alive-local`).
