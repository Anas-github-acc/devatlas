# DevAtlas — Batch 2: Status engine — tasks

## What was built

- `backend/app/poller.py` — async httpx probing, background loop
  (30 s tick) started from the app lifespan when `POLLER_ENABLED`
  (default 1; tests set it to 0). First timeout 15 s, one wake-up
  retry at 60 s; timeout-then-success = `cold-start` with note
  `Cold start - woke in Xs`; timeout twice = `down`;
  ConnectError/DNS = `down` immediately, no retry. Status <500 =
  up (slow over 5 s), 404 counts as alive, >=500 = down.
  `write_check` flips an unverified project to verified on a
  passing check, never un-verifies on a failure. `uptime` counts
  up + slow + cold-start as up; empty window returns null, never a
  fake 100. `consecutive_failures` (trailing run of down) is there
  for Batch 4's incident rule (2 consecutive fails).
- Endpoints (all auth-required; `check-now` also CSRF + rate limit
  30/hour/user): `GET /projects/{id}/status`,
  `GET /projects/{id}/checks` (limit 1-100), `GET /projects/{id}/uptime`
  (hours 1-720), `POST /projects/{id}/check-now`.
- Migration `0002_batch2_checks` + `alembic/env.py` batch mode.
- `.github/workflows/keep-alive.yml` — GitHub Actions, every 5 min,
  GETs `${DEVATLAS_API_URL}/api/v1/health` (repo variable; no-op
  with a message until it is set after the Batch 8 Render deploy).
  cron-job.org documented in the file as fallback.
- `backend/scripts/probe_batch2.py` — DB-backed probe (see below).
- Rung check interval 5 -> 2 min: `seed_projects.json` + live DB
  row PATCHed via the API as owner (verified in the probe).

## Batch 1 schema drift found (and fixed here)

Migration 0001 created `checks.status` while `models.Check` expects
`result`, and `incidents` as opened_at/resolved_at/status while
`models.Incident` expects started_at/ended_at/duration_s. Nothing
wrote to either table in Batch 1, so it went unnoticed. 0002
renames the columns, adds `checks.note` + the composite indexes,
and drops the Batch 1 `incidents.status` column.
Remaining drift (NOT fixed here — each is fixed in the batch that
first writes the table): `integrations` (migration has
user_id/display_name/token_*; model has key_encrypted/key_last4 —
Batch 5), `deploys` (migration has url/deployed_at; model has
commit_message/duration_s/created_at — Batch 5), `actions`
(migration has detail; model has status/result — later batch),
`users.updated_at` (extra column in DB, harmless).

## Bugs found while building (all fixed in this batch)

1. SQLite DROP COLUMN blocked by an index: 0002's
   `drop_column("incidents", "status")` failed with
   `error in index ix_incidents_status after drop column` — the
   0001-created index references the column. Fix: drop the index
   first. (The first pytest run then left a half-migrated test DB
   with alembic_version stuck at 0001, because SQLite DDL is
   non-transactional here — the test DB is a throwaway, deleted and
   rebuilt by the lifespan.)
2. Plain `op.alter_column` nullability change compiles to
   `ALTER TABLE incidents ALTER COLUMN summary DROP NOT NULL`,
   which SQLite rejects (`near "ALTER": syntax error`) — the
   `render_as_batch=True` env flag does NOT route direct
   `op.alter_column` calls through batch mode. Fix: 0002 uses
   explicit `with op.batch_alter_table(...)` blocks for every
   column change. The env flag stays (helps autogenerate), but the
   migration must not depend on it.
3. `project_uptime` referenced `project.id` where only
   `project_id` was bound (NameError) — fixed.
4. `test_health_ok` asserted alembic head `0001` — updated to
   `0002` (the head advances every batch; this assertion must be
   bumped per batch).
5. Batch 2's db-only tests collided on `users.email` UNIQUE:
   the `db` fixture did not wipe rows (only the `client` fixture
   did). Fix: `db` fixture wipes rows at setup.
6. httpx MockTransport never enforces client timeouts — a handler
   that sleeps 0.3 s just returns 200, so the two timeout tests
   could not fail the first try. Fix: the handlers raise
   `httpx.TimeoutException` directly (what the real transport
   raises). Production `probe_url` was correct all along; the
   real-transport proof is in probe_batch2.py (local sleep server,
   "woke in 15.1s").
7. `_seed_checks` assigned results[0] the NEWEST timestamp, so
   `["up","down","down"]` read back as newest-first and
   `consecutive_failures` returned 0. Fix: results[0] is the
   OLDEST check (chronological order).
8. Probe script bugs (probe only, not the app): read the status
   endpoint's `latest` key instead of `latest_check`, and looked
   for a `check_url` field the list endpoint does not return
   (it returns `live_url`/`health_url`). Fixed.

## Tests

`pytest tests/ -q` on the laptop: **43 passed** (Batch 1's 21 +
Batch 2's 22), 0 failed. Test log:
`backend/pytest-batch2.log` (last run 2026-11-30 22:1x).

## Live verification (2026-11-30 ~22:15, after restart)

Backend restarted (old uvicorns 29964 + 15848 killed by PID;
new server PID 21752, parent 26780 — uvicorn runs as a
parent + server child; kill the parent to stop both). Health:
`{"status":"ok","service":"devatlas","db":"ok","alembic":"0002",
"mail":{"configured":false}}`. Migration 0002 applied on Neon
(Postgres, transactional DDL).

`backend/scripts/probe_batch2.py` — **PROBE PASSED, all checks
green.** Live poller rows (first cycle, ~16:04 UTC+6):

| Project | Result | Detail |
|---|---|---|
| n8n-master | down | ConnectError — matches the known-down state |
| Canvix | up | 200, 190 ms |
| DOVIRA | up | 200, 3675 ms |
| Portfolio | up | 200, 961 ms |
| SaveClip | cold-start | 404, 18541 ms, "Cold start - woke in 18.5s" |
| Swift Logistics | down | "Timeout on first try and on wake-up retry" — known daily Render crash, recorded honestly |
| Rung | up | 200, 217 ms (re-checked 16:07 — the 2 min interval is working) |

Deterministic proofs (real transport): local sleep server
(20 s first hit) -> `cold-start`, "woke in 15.1s"; closed port
127.0.0.1:59999 -> `down`, ConnectError. Rung 24 h uptime:
100.0% (checks=2 — real numbers, both up so far).

## Push status

- The Batch 2 code commit (15 files) was split from the workflow file before pushing:
  the code commit pushed fine, but `.github/workflows/keep-alive.yml`
  lives in its own local-only commit — the GitHub token lacks the
  `workflow` scope, so GitHub refuses any push that creates/updates
  a workflow file (`refusing to allow a Personal Access Token to
  create or update workflow ... without workflow scope`). The
  workflow commit will push once the token gains `workflow` scope
  (same known limitation as Rung's token). Functionally nothing is
  lost: the workflow is a no-op until `DEVATLAS_API_URL` is set
  after the Batch 8 Render deploy anyway.

## Not in this batch (still open)

- Keep-alive workflow is a no-op until `DEVATLAS_API_URL` is set
  as a repo variable after the Batch 8 Render deploy.
- SSRF: the poller fetches owner-configured URLs including
  localhost (Canvix/n8n need it). v1 is single-owner, so the
  owner can only probe their own targets. In v2 (multi-user) the
  poller must denylist metadata/private ranges before fetching.
- Raw checks are kept 30 days, then rolled into hourly summaries
  (plan §8) — not built yet; record as future work.
- The 3 Unverified projects (Expense Tracker, Movie Collection,
  ZARA) stay Unverified — the poller checks only projects with
  real URLs (7 of 10 have one).
