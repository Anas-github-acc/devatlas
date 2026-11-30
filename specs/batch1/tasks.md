# DevAtlas — Batch 1: Foundation — tasks

## URL verification evidence (all checked 2026-11-30, before build)

| # | Project | live_url | Evidence |
|---|---|---|---|
| 1 | Rung | https://rung-cp.vercel.app | Frontend 200 (0.56 s); backend health `{"status":"ok"}` |
| 2 | Swift Logistics | https://swift-logistics-api.onrender.com | Service EXISTS on Render (srv-danubpjtqb8s73d6qbbg) but root URL timed out after 70 s — backend down (known daily crash). Frontend https://swift-logistics-frontend.vercel.app/ 200 |
| 3 | Expense Tracker API | — | NO live URL anywhere: no Render service on the account, repo `Khalid635/expense-tracker-api` has no homepage → **Unverified** |
| 4 | Movie Collection API | — | NO live URL anywhere: no Render service, repo `Khalid635/Movie-Collection-API` has no homepage → **Unverified** |
| 5 | SaveClip | https://saveclip-green.vercel.app | Frontend 200 (0.57 s); backend https://saveclip-backend.onrender.com responds (404 on `/` — alive, no health endpoint) |
| 6 | Portfolio | https://khalid-portfolio-lac.vercel.app | 200 (0.69 s) |
| 7 | DOVIRA | https://dovira-six.vercel.app (landing) | Landing 200 (2.09 s); app itself is desktop, status via GitHub releases |
| 8 | ZARA | — | Local only: no repo on GitHub, no port → **Unverified** |
| 9 | Canvix | http://localhost:3000 | Health 200 from the laptop (dev server running, PID 11480); VM tunnel :13000 was down at check time (watchdog handles it) |
| 10 | n8n-master | http://localhost:5678 | Server DOWN at check (no n8n process on laptop); order-app :3001 200; Neon DB reachable. URL is real; status recorded honestly |

Repo list source: `GET https://api.github.com/users/Khalid635/repos`
(homepage field). Render services source: `render.py services`.

## AI feature — decision recorded (NOT Batch 1)
- Plan §2 said v1 has NO AI feature. On a voice call 2026-11-30 20:00
  Khalid said "AI feature তো থাকবেই" — his word is final.
- This batch does NOT build AI. Placement to be decided by the parent
  (recommendation: after Batch 8 / v1.5, once monitoring is proven —
  an AI layer needs real check/deploy data to be useful, and building
  it before the data exists repeats the "half-done feature" trap the
  plan warns about).

## Build checklist
- [x] Spec written (specs/batch1/spec.md)
- [ ] Backend: config, db, models, crypto, audit, auth, ratelimit,
  totp, mailer, main, alembic 0001
- [ ] Backend venv + pinned install on laptop
- [ ] `alembic upgrade head` on Neon — all tables present
- [ ] Pytest green (SQLite, laptop)
- [ ] Backend running on :8000 (Neon) — health ok with DB + alembic
- [ ] Probe script vs Neon: register → verify → login → me → CRUD
- [ ] Owner seed: khalidmasud22@gmail.com + 10 projects via API
- [ ] Frontend: scaffold, auth pages, projects list/detail/form,
  settings (password change + TOTP)
- [ ] `apple-touch-icon.png` 180×180 from favicon.svg (PIL)
- [ ] Frontend build green; dev server serves; CDP screenshots
  (login + projects list), 0 console errors
- [ ] Git init + commit; GitHub repo `devatlas` (public) + push
- [ ] Report: commit hash, verification evidence, pending items

## Open items / risks (for the parent)
- **Owner password:** the seed creates `khalidmasud22@gmail.com` with a
  strong random password stored ONLY in laptop-local
  `D:\Projects\mission-control\.env` (`DEVATLAS_OWNER_PASSWORD`,
  gitignored, never in chat/repo). Khalid must change it after first
  login (Settings → change password). How the password reaches him is
  the parent's call — the file is on his own laptop.
- **Email delivery:** no Resend key in Batch 1, so verification codes go
  to `backend/dev_outbox.log` (laptop). Resend setup is a deploy-time
  task (Batch 8 / deploy). Until then, self-registration from outside
  the laptop cannot receive codes.
- **n8n down:** the n8n server process was not running on the laptop
  at seed time. The inventory records the URL honestly; Batch 7's local
  agent will report live state. No action in Batch 1.
- **Swift Logistics backend down:** same — recorded honestly, not fixed
  here (that service has a separate standing issue).

## Batch 1 — build result (2026-11-30, on the laptop)

- **Commit:** `283ddac` on `main` — "Batch 1: foundation - FastAPI auth + Neon + React overview"
- **GitHub:** https://github.com/Khalid635/devatlas (public, pushed, askpass deleted)
- **Frontend:** Vite + React 19 + TS + Tailwind v4 + framer-motion. `npm run build`
  green (455 modules, JS 435.76 kB). Dev server http://localhost:5173
  (WMI-detached, survives SSH sessions). Login page visually verified
  (1280x900, 0 console errors); Overview shell visually verified logged in
  as the owner — 10 project cards, Verified/Unverified badges.
  Motion-ready: framer-motion + CSS 3D foundation (perspective/tilt,
  transform/opacity only, prefers-reduced-motion honoured). Full motion
  treatment is Batch 3.
- **Backend:** FastAPI, 21/21 pytest pass (tests/test_batch1.py, SQLite).
  Alembic 0001 applied to Neon (Postgres 18.7, 12 tables + alembic_version).
  Backend http://localhost:8000 (WMI-detached). Health:
  `{"status":"ok","service":"devatlas","db":"ok","alembic":"0001","mail":{"configured":false}}`
  (mail unconfigured = dev outbox mode, no Resend key yet).
- **DB-backed probe vs Neon:** `scripts/probe_neon.py` 13/13 PASS
  (register -> code from outbox -> verify -> login -> me -> create/list/
  archive project -> logout -> me 401; probe user deleted).
- **Owner:** khalidmasud22@gmail.com (id 5, email verified). Password is a
  strong random value stored ONLY in D:\Projects\mission-control\.env as
  DEVATLAS_OWNER_PASSWORD — Khalid must change it after first login
  (Settings -> change password). No other users in the DB (probe + debug
  users deleted).
- **Projects seeded (10):** Rung, Swift Logistics, Expense Tracker API,
  Movie Collection API, SaveClip, Portfolio, DOVIRA, ZARA, Canvix,
  n8n-master. Verified: 7 yes, 3 no (Expense Tracker, Movie Collection,
  ZARA — no live URL found, honestly Unverified). Swift Logistics backend
  down (known daily Render crash); n8n server down at check.
- **Bugs found + fixed during the build:**
  1. Four route decorators used `{project_id}` inside an f-string (NameError
     at import) — fixed to `{{project_id}}`.
  2. `IS_PROD` was derived from DATABASE_URL, so local dev against Neon got
     `__Secure-` cookies that plain HTTP never sends back — every mutation
     403'd. Fixed: IS_PROD is ENV-only now (local dev = Lax/plain even with
     a Postgres URL; Render sets ENV=production for Secure/None).
  3. Login/verify rotate the CSRF token; the frontend cached the first
     token and the probe/seed scripts reused the old one — all got 403
     after login. Fixed: client.ts learns the rotated token from any
     response body; probe + seed scripts refresh the header after login.
  4. Project type/tier enums differed between backend and frontend
     (backend lacked "automation"/"other"/"trial"). Aligned to the union:
     website, api, desktop, local, service, automation, other;
     free, paid, trial.
  5. Tests: Windows holds the SQLite file open — fixture now wipes rows
     instead of deleting the file; test POSTs must all send CSRF headers
     (the 403s were the app working correctly); the reset URL sits on its
     own outbox line (helper scans following lines); backup codes = 10.
- **Dev-server restarts:** if the laptop reboots, double-click
  `start-frontend.bat` / `start-backend.bat` (or re-spawn via WMI).
  Servers die with a laptop restart; they survive SSH disconnects.
- **Still pending (not Batch 1):** Resend setup for real email delivery
  (deploy-time, Batch 8); AI features (Khalid: WILL be in DevAtlas — batch
  TBD after v1 monitoring is proven); n8n server not running on the
  laptop (Batch 7's local agent reports live state); Swift Logistics
  backend daily crash (separate issue).
