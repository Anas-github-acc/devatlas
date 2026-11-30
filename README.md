# DevAtlas

All your projects, one view. A private dashboard that monitors every
project you build — status, deploys, repos and activity in one place.

- **Frontend:** React + Vite + TypeScript (Vercel)
- **Backend:** FastAPI + PostgreSQL (Render)
- **Database:** Neon Postgres

## Batches

- **Batch 1 — Foundation (done):** repo, FastAPI + React structure,
  auth (security checklist), Neon DB, project CRUD, 10 inventory
  projects verified. Verification: register/login DB-backed probe
  passes; all 10 projects saved with real URLs.
- **Batch 2 — Status engine:** poller, health check, cold-start
  retry, checks table, uptime (+ external cron ping to wake the
  Render backend).
- **Batch 3 — Overview UI:** dark navy dashboard, project cards,
  status colours, mobile view, CSS 3D motion (FleetFlow style),
  stale-project indicator.
- **Batch 4 — Incidents:** auto-open/close, banner, history, daily
  summary.
- **Batch 5 — Integrations:** Vercel + Render deploy feed, GitHub
  repo feed, token encryption.
- **Batch 6 — Detail + Activity:** project detail page,
  response-time graph, combined timeline, quick links.
- **Batch 7 — Local agent:** laptop agent script (n8n, Canvix,
  order-app reports; "laptop off" state).
- **Batch 8 — Launch polish:** Lighthouse 90+ target, error states,
  README; v1 "done" after 7 days of own use.

**AI features** (Khalid's call, 2026-11-30): DevAtlas WILL have AI
features — batch placement to be decided after v1 monitoring is
proven. Not in Batch 1.

**Design:** navy `#0F172A`, sky blue `#38BDF8`, white `#F8FAFC`.
Normal Inter/system typography, no AI look: solid colours, no
gradients, no emojis in the UI. Motion is CSS 3D transforms
(perspective/tilt/depth) + GPU-cheap transform/opacity only — no
three.js/WebGL (Rung's hero proved the cost).

## Batch 2 — status engine (done 2026-11-30)

Poller inside the FastAPI backend (30 s tick): health checks for
every project with a URL, cold-start retry (15 s first try, one
60 s wake-up retry — a slow first response is logged
"Cold start - woke in Xs", never marked down), checks table,
uptime over 24 h / 7 d / 30 d from real rows. Rung is checked
every 2 min, everything else every 5 min. A GitHub Actions
workflow (`.github/workflows/keep-alive.yml`) pings the backend
every 5 min once `DEVATLAS_API_URL` is set after the Render
deploy. Live probe (`backend/scripts/probe_batch2.py`) passed:
SaveClip proved a real cold-start ("woke in 18.5s"), Swift
Logistics and n8n honestly recorded down. Tests: 43 passed
(Batch 1's 21 + Batch 2's 22).

## Local dev

```bash
# Backend (http://localhost:8000)
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
pip install -r requirements-test.txt
uvicorn app.main:app --reload --port 8000

# Frontend (http://localhost:5173)
cd frontend
npm install
npm run dev
```

Copy `.env.example` to `.env` and fill in `DATABASE_URL` (Neon pooled
URL) and a strong `SECRET_KEY`. Never commit `.env`.

## Security (automatic, every batch)

Email verification enforced; login rate limiting + lockout; optional
TOTP 2FA (authenticator app, never SMS); rate limits on every
sensitive endpoint; input validation; security headers (HSTS, CSP
frame-ancestors 'none', X-Content-Type-Options); fail-fast
SECRET_KEY; refresh-token reuse revokes the whole family; no
email/enumeration oracle; HttpOnly cookies + CSRF (same method as
Rung); pinned deps; non-root container; no secrets in code/bundle/
logs; DB-backed probes after every deploy. API keys encrypted at
rest; tokens shown as last 4 chars only.
