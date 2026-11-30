# DevAtlas — Batch 2: Status engine

## Goal
Poller inside the FastAPI backend, health checks for the seeded
projects, cold-start retry, checks table, uptime calculation.

Plan reference: `~/workspace/your_files/mission-control-plan/mission-control-plan.pdf`
§4.1 + §10, Batch 2. Verification: a test URL deliberately closed is
detected down; a Rung cold start is logged as "cold", not down.

## Decisions applied (parent brief, 2026-11-30)
- Check interval: 5 min default, **Rung 2 min** (seed JSON + live DB row
  updated from 5 to 2 in this batch). Interval is per-project
  (`projects.check_interval_minutes`, 1-60, editable via PATCH).
- Local agent: Batch 7, NOT this batch. The poller checks whatever URL
  a project has — including localhost URLs (Canvix :3000, n8n :5678) —
  because the dev backend runs ON the laptop. When the backend later
  deploys to Render, localhost checks cannot work from there; that is
  Batch 7's problem, recorded in tasks.md.
- External cron ping (approved improvement): a GitHub Actions workflow
  (`.github/workflows/keep-alive.yml`) pings the deployed backend every
  5 min to keep the Render backend + in-process poller awake. It reads
  the URL from the `DEVATLAS_API_URL` repo variable, which is set only
  after the Render deploy (Batch 8) — until then the workflow is a
  documented no-op. cron-job.org is the documented fallback.

## Scope — in
- `backend/app/poller.py`: async HTTP probing (httpx), classification,
  cold-start retry, due-project selection, uptime math, consecutive
  failure counting (for Batch 4), background loop started from the
  app lifespan (`POLLER_ENABLED` env kill-switch, default on).
- Poller loop: ticks every 30 s, checks due projects concurrently
  (semaphore 5). First attempt timeout 15 s; on timeout ONE retry
  with a 60 s timeout. Retry success = `cold-start` with note
  "Cold start — woke in Xs". Retry failure = `down`. Connection
  refused / DNS failure = `down` immediately (nothing is listening;
  a retry cannot wake it). Any HTTP response with status < 500 =
  the server is alive (`up`, or `slow` when response_ms > 5000);
  5xx = `down`. Projects with no URL are skipped (no rows written);
  the 3 Unverified projects stay Unverified.
- `checks.note` (new, migration 0002) carries the cold-start story
  ("Cold start — woke in 42.1s") and failure detail (truncated).
- A passing check on a project with `verified=false` flips it to
  verified with a `verified_note` ("Confirmed live by poller...") —
  the plan's Add-Project test-check behaviour. A failing check NEVER
  un-verifies (verified means "the URL is real", not "up right now").
- Endpoints (owner-scoped, auth required; reads unthrottled like the
  other Batch 1 reads, `check-now` rate-limited 30/hour/user):
  `GET /api/v1/projects/{id}/status` (latest check + 24 h uptime +
  consecutive failures), `GET /api/v1/projects/{id}/checks`
  (limit 1-100, default 50), `GET /api/v1/projects/{id}/uptime`
  (hours 1-720, default 24), `POST /api/v1/projects/{id}/check-now`.
- Uptime: up = up + slow + cold-start; down = down; not_checked
  excluded. Empty window returns `uptime_pct: null` (honest empty
  state, never a fake 100).
- Migration `0002_batch2_checks` + `alembic/env.py` batch mode.
- Tests: `backend/tests/test_batch2.py` (httpx MockTransport, fast
  timeouts via monkeypatched constants). Batch 1's 21 tests must
  still pass.
- Probe: `backend/scripts/probe_batch2.py` — scheduler proof (new
  check rows appear after a backend restart), deterministic
  cold-start proof (local sleep server: 20 s first hit, then fast),
  deterministic down proof (closed port), uptime returns real
  numbers, Rung interval is 2.

## Scope — out (later batches)
- Incidents auto-open/close (Batch 4; the poller's
  `consecutive_failures` helper is reused there). Overview UI motion
  (Batch 3). Vercel/Render/GitHub integrations (Batch 5). Detail +
  activity (Batch 6). Local agent (Batch 7). Resend real email
  (Batch 8 — mail stays dev-outbox). AI features (later batch, noted
  only). Deploy to Vercel/Render (Batch 8).

## Batch 1 schema drift found (fixed here / recorded)
- `checks` in Neon was created by migration 0001 with a `status`
  column; `models.Check` expects `result`. Nothing wrote to `checks`
  in Batch 1, so it went unnoticed. Migration 0002 renames
  `status` -> `result` and adds `note`. Same drift in `incidents`
  (opened_at/resolved_at/status vs models started_at/ended_at/
  duration_s) — aligned in 0002 as well, since the same rename
  machinery is already open. Remaining drift is DOCUMENTED in
  tasks.md, not fixed here: `integrations` (token_* vs key_*),
  `deploys` (url vs commit_message/duration_s), `actions`
  (detail vs status/result), `users.updated_at` (extra column,
  harmless). Each is fixed in the batch that first writes the table.

## Security notes
- Rate limit on the new mutation (`check-now`); input validation on
  `limit`/`hours` query params (bounded ints).
- SSRF note: the poller fetches owner-configured URLs, including
  localhost (Canvix/n8n need it). v1 is single-owner, so the owner
  can only probe their own targets. In v2 (multi-user) the poller
  must denylist metadata/private ranges before fetching — recorded
  in tasks.md, not built now.
- No secrets in code/logs: check notes carry only timings and
  truncated transport errors, never URLs with credentials or tokens.

## Verification (Batch 2 done means ALL of these)
1. `alembic upgrade head` applies cleanly on Neon (0002) and on a
   fresh SQLite test DB; `pytest` green (Batch 1 21 + Batch 2 new).
2. After a backend restart, the scheduler writes a check row for
   every project with a URL within ~90 s (probe proves it).
3. Cold-start proof (probe, deterministic): a URL that sleeps 20 s
   on first hit then answers fast records `cold-start` with a
   "woke in ~20s" note — never `down`.
4. Down proof (probe, deterministic): a closed port records `down`.
5. Uptime endpoint returns real numbers from real check rows
   (24 h / 7 d / 30 d); empty window returns null, not 100.
6. Rung `check_interval_minutes` is 2 in the DB and in seed JSON.
7. `git log` shows the Batch 2 commit(s); pushed to
   github.com/Khalid635/devatlas.
