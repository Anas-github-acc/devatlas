# DevAtlas — Batch 1: Foundation

## Goal
Repo, FastAPI + React structure, auth (full security checklist), Neon DB,
project CRUD, and the 10 inventory projects saved with verified real URLs.

Plan reference: `~/workspace/your_files/mission-control-plan/mission-control-plan.pdf`
§10, Batch 1. Verification: register/login DB-backed probe passes; all 10
projects saved with real URLs.

## Decisions applied (parent brief, 2026-11-30)
- Name: **DevAtlas** (decided by Khalid 2026-11-30; logo in `public/`).
- First project onboarded: Rung.
- Check interval default: 5 minutes.
- Local agent: yes — but the agent itself is **Batch 7, NOT this batch**.
- Design (Khalid, 2026-11-30 19:53): **normal font, NO AI look.** Clean
  professional typography (Inter + system stack). No purple/blue gradients,
  no generic AI aesthetics, no emojis in the UI. Theme from the DevAtlas
  logo: navy `#0F172A`, sky blue `#38BDF8`, white `#F8FAFC`.
  - Contrast rule: `#38BDF8` is a brand/decorative color only (logo ring,
    active indicators). Text and buttons use navy `#0F172A` (primary) and
    sky-600 `#0284C7` (links/accents) so contrast stays readable.
  - Status colors (plan §6): green live, amber slow/cold-starting,
    red down, gray local/unverified.

## Scope — in
- Git repo (local + GitHub `devatlas`, public), `.gitignore` (`.env` never
  committed), README.
- Backend (FastAPI, pinned deps): config (fail-fast SECRET_KEY), SQLAlchemy
  + Alembic migration `0001_initial`, security headers, body-size limit,
  CSRF (double-submit + Origin), CORS (explicit origins, no `*`).
- Auth: register (email verification enforced), verify-email, resend-code,
  login (rate limit + lockout per (email, IP)), TOTP 2FA setup/enable/
  disable/status/backup-codes, refresh rotation (reuse → revoke family,
  60 s grace), logout, logout-all, forgot/reset password, change-password
  (authenticated), `/auth/me`, `/auth/csrf`.
- Email: Resend if `RESEND_API_KEY` set, else dev-outbox log (same as Rung).
  No Resend key in Batch 1 — codes go to `backend/dev_outbox.log`.
- Security checklist (automatic, no exceptions): email verification;
  login rate limiting + lockout; optional TOTP 2FA (authenticator app,
  never SMS); rate limits on EVERY sensitive endpoint; input validation
  on all inputs (length-bounded, EmailStr); security headers (HSTS, CSP
  frame-ancestors 'none', X-Content-Type-Options, X-Frame-Options DENY);
  fail-fast SECRET_KEY; refresh reuse revokes whole family; no
  email/enumeration oracle (identical responses + dummy Argon2 work);
  HttpOnly cookie + CSRF (same full method as Rung); pinned deps;
  non-root container (Dockerfile); no secrets in code/bundle/logs;
  DB-backed probes after deploy.
- DevAtlas extras: integration API keys encrypted at rest (Fernet, key
  derived from SECRET_KEY); tokens shown as last-4 only; least-privilege
  read-only tokens.
- Models (plan §8, 7 tables + auth tables): users, refresh_tokens,
  email_verifications, password_reset_tokens, totp_secrets, backup_codes,
  projects, integrations, checks, incidents, deploys, actions.
- Project CRUD (owner-scoped by `user_id` on every query): list, create,
  get, update, archive/unarchive. Validation: name 1–100 chars, URLs
  http/https max 2048, interval 1–60 min, type/tier enums.
- Seed the 10 inventory projects via the API as the owner account
  (proves the CRUD path end to end). URLs verified 2026-11-30 (see
  `tasks.md` for the per-project evidence). Expense Tracker API and
  Movie Collection API have **no live URL anywhere** — they enter with
  `verified=false` ("Unverified" tag), never a fake status. ZARA is
  local-only (no repo, no port) — `verified=false`.
- Frontend (Vite + React 19 + TS + Tailwind v4): login, register,
  verify-email, forgot/reset password, projects list, project detail,
  add/edit project, settings (change password, TOTP setup). Favicon via
  `<link rel="icon" type="image/svg+xml" href="/favicon.svg">`;
  `apple-touch-icon.png` 180×180 exported from `favicon.svg` (SVG
  favicon does not work on iPhone home screen / old browsers).
- Health endpoint `/api/v1/health` with DB + alembic check.
- Tests: pytest (SQLite) for auth + CRUD + security invariants; probe
  script `backend/scripts/probe_neon.py` for the DB-backed
  register/login flow against Neon.

## Scope — out (later batches)
- Poller / status engine (Batch 2), overview UI polish (Batch 3),
  incidents (Batch 4), Vercel/Render/GitHub integrations (Batch 5),
  detail + activity (Batch 6), local agent (Batch 7), launch polish
  (Batch 8).
- No Turnstile in Batch 1 (Rung added it in Batch 15; plan does not
  require it here). No Google OAuth. No RLS policies in Batch 1 —
  v1 is single-owner; ownership is enforced by `user_id` filters on
  every query. RLS comes with multi-user (v2).

## Deliberate simplifications vs Rung (recorded, not accidental)
- Cookie names are `dv_*` (not Rung's `cp_*`): on localhost both apps
  share the `localhost` cookie scope (ports do not separate cookies),
  so distinct names avoid cross-app collisions in dev.
- TOTP/encryption domain-separation strings use `devatlas-*`, not
  `cp-compass-*`.
- No `demo` endpoints, no public profile, no CF/ML code — DevAtlas
  Batch 1 is auth + registry only.

## Verification (Batch 1 done means ALL of these)
1. `alembic upgrade head` applies cleanly on Neon; `\dt` shows all
   tables.
2. Pytest green on the laptop.
3. Probe script against Neon: register → verify (code from dev outbox)
   → login → `/auth/me` 200 → create 10 projects via API → list
   returns 10 → probe user cleaned up. Owner account
   `khalidmasud22@gmail.com` keeps the seeded projects.
4. Frontend builds (`tsc + vite build`) with 0 errors; dev server
   serves login + projects list; CDP screenshots show the real UI
   with 0 console errors.
5. `git log` shows the Batch 1 commit(s); GitHub repo `devatlas`
   exists (public) and `main` is pushed.
