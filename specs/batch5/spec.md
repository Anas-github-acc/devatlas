# Batch 5 — Integrations (groundwork)

## Goal
See each project's repo and deploy state without leaving DevAtlas:
GitHub last commit + open PRs, Render deploy history — read-only,
honest about what is not configured yet.

## Scope (groundwork)
- One server-side token per provider from the environment:
  `GITHUB_TOKEN` (falls back to Khalid's HKCU token on Windows;
  public repos also sync unauthenticated) and `RENDER_API_KEY`
  (empty slot in `.env` until Khalid creates a key).
- Per-project sync state on the `integrations` row (external id,
  last sync, status, error, JSON snapshot); Render deploys mirrored
  into `deploys` with upsert on the provider deploy id.
- Per-project encrypted keys (Batch 1 schema intent) are deferred;
  tokens never reach the client either way.

## Schema
- Migration 0005: integrations sync columns + deploys.external_id
  (unique per project/provider).
- Migration 0006: aligns the 0001 table shapes with models.py
  (token_* → key_*, drop user_id/display_name/url, add deploy
  commit/duration/created fields, per-project provider uniqueness).
  Both tables were empty; nothing was lost. The drift existed since
  Batch 1 and surfaced only when Batch 5 first queried the tables.

## API
- `GET /api/v1/projects/{id}/integrations` — GitHub + Render state
  and the latest 10 deploys.
- `POST .../integrations/github/sync` — repo snapshot (default
  branch, last commit, open PRs). A failed sync is a state
  (`last_status=error` + message), never a 500.
- `POST .../integrations/render/sync` — deploy mirror; without a
  key returns `not_configured`, without a service ID returns
  `needs_service_id`.
- `PUT .../integrations/render` — set the Render service ID
  (validated `srv-...` shape).
- Security: owner-scoped (404, no oracle), CSRF via middleware,
  rate limits (read 600/h, sync 30/h, configure 30/h), audit
  events, provider calls time out at 15 s.

## Frontend
Project detail gains an Integrations section (replacing the old
Activity placeholder):
- GitHub card: repo link, branch + open PRs, last-commit tile
  (sha, message, author, relative time), sync state, Sync now.
- Render card: honest not-configured state with the exact setup
  steps; service-ID input once a key exists; deploy list with
  status chips, commit, relative time, duration.
- BoardUI toasts on sync (live "Syncing…" → result), skeletons
  while loading, designed empty/error states.

## Verification
- Backend: 85 tests (74 → 85; 11 new in test_batch5.py with
  monkeypatched provider HTTP: snapshot storage, 404-as-state,
  not-configured/needs-service paths, deploy upsert dedupe,
  owner isolation, service-ID validation).
- Live probe: GitHub sync on Rung returned real data (last commit
  be14883, authenticated); Render returned not_configured.
- Screenshots: Rung detail (synced GitHub + not-configured Render),
  sync toast, no-repo project state; 0 console errors.

## Limits / Khalid's one step
- **Render needs his API key**: create at Render → Account
  Settings → API Keys, put `RENDER_API_KEY=...` in
  `D:\Projects\mission-control\.env`, restart the backend, then
  set each project's service ID in the panel. Until then Render
  shows the not-configured state (by design).
- Sync is manual (Sync now); scheduled background sync is a later
  batch.
- GitHub shows repo head state only (no PR list detail, no
  Actions status yet).
- Vercel/Neon providers exist in the schema comment only.
