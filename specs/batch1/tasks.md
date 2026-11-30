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
