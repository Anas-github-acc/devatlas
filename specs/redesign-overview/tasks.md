# DevAtlas — Overview redesign — tasks

Khalid's verdict 2026-11-30 23:03: "dashboard seriously ato simple
hobe? amar ektu o pochondo hoy nai" + "tomake dashboard er koto gulo
video dilam oy type er banaba". The Batch 3 Overview worked but was
too plain. This redesign rebuilds the Overview page in the style of
the dashboard reels he shared (FleetFlow AI, Code XR Admin
Dashboard V2 glassmorphism, Code & Chill Fama banking dashboard),
synthesised — no one reel copied literally. Rung's premium dark
glassy look is the quality bar.

## What changed (frontend only — no backend, poller or test changes)

- `frontend/src/index.css` — `.glass` / `.glass-down` utilities:
  translucency + backdrop blur + soft borders + shadow. Depth from
  translucency, never colour gradients. Theme comment updated (Batch 1
  said "no glass blur" — the redesign explicitly adopts glass per
  the Code XR reference and Khalid's verdict).
- `frontend/src/components/Sparkline.tsx` (new) — SVG response-time
  line from REAL check rows (`GET /projects/{id}/checks?limit=24`,
  newest first, reversed to chronological). Only checks that measured
  a response are plotted; down checks carry no response_ms and are
  skipped, never invented. < 2 measured points = "Not enough history
  yet". Flat solid fill at low opacity, no gradients.
- `frontend/src/components/ActivityFeed.tsx` (new) — latest check
  event per project, newest first, from the overview payload (Batch 2
  poller data). No invented events; a project with no checks has no
  row. Rows reveal blur-to-sharp, staggered (FleetFlow reel style);
  transform/opacity/blur only; reduced-motion shows them instantly.
- `frontend/src/pages/Overview.tsx` — Fama-style dense layout:
  summary strip (4 glassy count-up tiles) + atlas health proportion
  bar (real summary counts as segments); attention box for down
  projects (name + "N failed in a row" + poller note + last checked);
  two-column desktop layout — cards left, activity feed rail right
  (sticky, 320 px), stacks on mobile. Page entrance: the whole
  dashboard appears small + 3D-tilted, then straightens and scales
  up (FleetFlow reel). History for sparklines is fetched with
  `Promise.allSettled` — one failed call never breaks the page.
- `frontend/src/components/ProjectCard.tsx` — glass styling
  (`.glass`, `.glass-down` keeps the red border on down cards),
  sparkline under the description, arc-fan entrance variants
  (rotateY alternates by column, settles into the grid). Down-first
  ordering, stale indicator, quick-view modal — all kept from Batch 3.
- `shots/shot-scrolled.mjs` (new dev helper) — shot-logged-in with a
  scroll + settle wait, for verifying content below the fold.

## Verification (DONE 2026-11-30 ~23:15, laptop)

- [x] `npm run build` green (tsc + vite, 460 modules, JS 461.48 kB).
- [x] `pytest tests/ -q` on the laptop (venv python -m pytest from
  backend/): **49 passed** (Batch 1 21 + Batch 2 22 + Batch 3 6).
  NOTE: bare `pytest.exe` fails with `ModuleNotFoundError: No module
  named 'app'` — the working invocation is
  `.venv\Scripts\python.exe -m pytest tests\ -q` from backend/.
- [x] CDP screenshots (logged in as owner, real data, **0 console
  errors** each): 1440 px desktop + 390 px mobile + 390 px
  reduced-motion + 1440 px scrolled. Desktop: health bar, attention
  box ("2 down", n8n-master 11 failed in a row, Swift Logistics 10),
  activity rail. Scrolled: real sparklines — Rung "last 24 checks"
  with cold-start spikes, DOVIRA/Canvix/Portfolio/SaveClip "last 11
  checks", Expense Tracker honest "Not enough history yet" +
  "Stale — no checks yet" + "Never". Mobile: tiles 2x2, health bar,
  attention box, down card first. Reduced-motion: identical layout,
  values instant.
- [x] Batches 1–3 intact: login, CRUD, poller, all tests pass;
  backend health ok (alembic 0002), frontend 200.
- [x] Commit + push to github.com/Khalid635/devatlas (see below).

## Not in this redesign (still open)

- Incidents auto-open/close + banner (Batch 4). Integrations
  (Batch 5 — incl. GitHub sync, when the stale indicator gets its
  real last-activity signal). Detail page graph + activity timeline
  (Batch 6). Local agent (Batch 7). Resend email (Batch 8 — mail
  stays dev-outbox). AI features (later batch). Deploy to
  Vercel/Render (Batch 8). Keep-alive workflow still local-only on
  branch `keep-alive-local` (token lacks workflow scope).
