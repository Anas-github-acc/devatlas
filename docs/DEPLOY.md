# DevAtlas deploy notes

## Production deploy — 2026-12-09

DevAtlas is deployed for the owner's own use (registration closed,
single owner account):

- Frontend: https://devatlas-ddux.onrender.com (Render static site
  `srv-dccf66eq1p3s73fvunq0`, root `frontend`, SPA rewrite to
  `/index.html`, `VITE_API_URL` points at the backend).
- Backend: https://devatlas-api-fhsy.onrender.com (Render web service
  `srv-dccf5vetlv9c73ctb3m0`, Docker from `backend/Dockerfile`,
  free plan, Singapore). Health: `/api/v1/health`.
- Database: existing Neon `devatlas` project (same DB local dev uses,
  so the owner account and agent token carry over unchanged).
- Env on Render: `ENV=production`, `REGISTRATION_OPEN=0`,
  `CORS_ORIGINS`/`FRONTEND_URL` = the frontend URL, fresh
  `SECRET_KEY` (recorded locally as `RENDER_SECRET_KEY` in the
  laptop `.env`, never committed).
- Registration gate: `REGISTRATION_OPEN` env (production defaults
  closed; local dev defaults open). `/auth/register` returns
  403 "Registration is closed." when shut.
- Local agent now reports to the cloud backend
  (`local-agent/devatlas-agent.json` `backend_url`); the previous
  local config is kept as `devatlas-agent.local-backup.json`.
  The local backend still runs as a fallback UI with
  `POLLER_ENABLED=0` so the cloud backend is the only poller.
- Caveats: Render free web services sleep when idle — the first
  request after a quiet spell can take ~30-50 s. No `RESEND_API_KEY`
  is set, so password-reset email cannot send yet; set one in the
  Render env when mail is wanted. The Vercel connector lacked team
  access for this account, so the frontend lives on Render; moving
  it to Vercel later is a plain git import with the same
  `VITE_API_URL`.
