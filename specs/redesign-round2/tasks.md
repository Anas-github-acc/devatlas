# DevAtlas — Overview redesign round 2 — tasks

Khalid's feedback 2026-11-30 23:18: "r o advance koro left side bar
koi graph bar koi? pie chart koi etc kichui nai" + tapped
"Color/theme বদলাও". The round-1 redesign (glassy cards, health
bar, attention box, sparklines, activity feed) was still not
enough — he wants a proper advanced admin dashboard like the reels
he shared (FleetFlow AI, Code XR Admin Dashboard V2
glassmorphism, Code & Chill Fama banking dashboard).

## What changed (frontend only — no backend, poller or test changes)

- `frontend/src/index.css` — theme shift: accent sky-blue #38BDF8
  → teal #2DD4BF (the teal Khalid himself picked for Rung on
  2026-11-28), plus cyan #22D3EE as `--color-accent-2` for chart
  highlights. Navy #0F172A base kept; the DevAtlas logo file
  stays sky-blue. No gradients, no emojis, Inter/system font.
- `frontend/src/components/Layout.tsx` — left sidebar on desktop
  (fixed, 256 px, logo + nav + owner email + Sign out at the
  bottom; plain inline-SVG stroke icons, never emoji). Nav:
  Overview / Projects / Incidents / Settings. Below `lg` the
  sidebar hides and the pre-existing top header shows instead
  (mobile behaviour unchanged).
- `frontend/src/pages/Soon.tsx` (new) + routes in `App.tsx` —
  honest placeholders for the sidebar destinations that do not
  exist yet: /projects ("coming in Batch 6", detail + graph) and
  /incidents ("coming in Batch 4", auto-open/close + history).
  Each says plainly what it will be and links back to the
  Overview — never a dead link that pretends to work.
- `frontend/src/components/ResponseBarChart.tsx` (new) — hand-rolled
  SVG horizontal bars, one per project from the REAL latest check
  in the overview payload, fastest first. Down / never-checked
  projects draw a dashed "No data" row, never an invented value.
  Linear scale with labelled max, so a cold-start spike reads
  honestly against the rest.
- `frontend/src/components/StatusDonut.tsx` (new) — hand-rolled SVG
  donut from the REAL overview summary counts (Live / Slow / Down /
  Unverified) with legend + percentages and the total in the
  centre. Zero projects = the honest empty state.
- `frontend/src/pages/Overview.tsx` — analytics section between
  the attention box and the cards grid: bar chart (3/5 width) +
  donut (2/5), glassy, fade-in with reduced-motion respected.
  Everything from round 1 kept: glassy cards, health bar,
  attention box, sparklines, activity feed, down-first ordering,
  red borders, stale indicator, quick-view modal.
- `shots/shot-round2.mjs` (dev helper, gitignored — stays
  laptop-local) — like shot-logged-in.mjs but waits 8 s after
  navigation so the entrance motion has fully settled (the round-1
  proof shot was caught mid-animation), and FULLPAGE=1 captures
  beyond the viewport. PATH_ROUTE env picks the route (default "/").

## Verification (done 2026-11-30 ~23:52, after laptop restart)

- [x] `npm run build` green (tsc + vite) — 463 modules, JS 470.27 kB.
- [x] `pytest tests/ -q` on the laptop (`.venv\Scripts\python.exe -m pytest tests\ -q` from backend/): 49 passed (35 warnings, pre-existing deprecations). NOTE: bare `pytest.exe` fails with `ModuleNotFoundError: No module named 'app'`.
- [x] CDP screenshots (logged in as owner, real data, 0 console errors each): 1440 px desktop settled + 390 px mobile settled + 390 px reduced-motion + full-page desktop (scrollHeight 2475). All four read: sidebar renders with all 4 nav items, bar chart shows real values with "No data" rows for down/unverified, donut slices match the summary counts (Live 4 / Slow 0 / Down 3 / Unverified 3), teal accent visible on buttons/links, no mid-animation blur. Note: Canvix shows Down at shot time (its dev server was not restarted after the laptop reboot — real data, not a bug).
- [x] Batches 1–3 + round 1 intact: login, CRUD, poller, all tests pass; backend health ok (alembic 0002), frontend 200.
- [x] Commit + push to github.com/Khalid635/devatlas (hash in the commit log).

## Reel transferables (5 dashboard reels watched 2026-11-30 23:40, Cloud Env 1 — for the NEXT round, not built here)

- Code & Chill Project Management Dashboard: dark Time Tracker card with live ticking timer + concentric progress arcs; count-up KPIs; chart tooltip + sweeping cursor.
- Atelier (@soidesmax): light/dark theme pair; large editorial headline inside the dashboard; black hero stat card as focal point.
- Code XR Dashboard V14: "Good morning, [name]" greeting; single hero number anchoring the page; one accent colour used sparingly.
- Code XR Glassy Dashboard V2: hover-lift (y:-5) micro-interaction — ALREADY covered by the existing `.card-tilt` hover (transform-only, reduced-motion handled); no change needed.
- Code XR Dashboard V22: branded dark-teal splash/loading screen with logo; pastel-coded collections grid for grouping projects.
- Profile picture (Khalid asked 2026-11-30 23:39 — not in any plan): possible later addition in the sidebar (needs his photo); NOT built now. AI features: later batch (decided on the voice call).

## Notes (2026-11-30 night)

- SSH to the laptop died 23:20–23:43 ("Connection closed by UNKNOWN port 65535", failing at the auth step even after `Restart-Service sshd`); fixed by Khalid restarting the laptop at 23:40.
- Servers die on reboot — restart via WMI Invoke-CimMethod Win32_Process.Create. Feed PowerShell via stdin (`powershell -NoProfile -Command -`); the inline `-Command "..."` version with nested quotes hung the ssh session with no output.
- Stop the Vite dev server before scp uploads (EBUSY race crashed it once); restart the frontend right after via WMI.
- `shots/` is gitignored — shot-round2.mjs stays laptop-local.

## Not in this round (still open)

- Incidents auto-open/close + banner (Batch 4). Integrations
  (Batch 5 — incl. GitHub sync, when the stale indicator gets its
  real last-activity signal). Detail page graph + activity timeline
  (Batch 6). Local agent (Batch 7). Resend email (Batch 8 — mail
  stays dev-outbox). AI features (later batch). Deploy to
  Vercel/Render (Batch 8). Keep-alive workflow still local-only on
  branch `keep-alive-local` (token lacks workflow scope).
