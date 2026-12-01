# DevAtlas redesign round 7 — modern polish 9/10 + HRM anatomy (2026-12-01)

Khalid's instruction (voice call 2026-12-01 ~11:02): take the look to a
modern level, at least 9/10; colour combination to 10/10. His bar
stays: looks 100/100, quality 100/100, verified before claiming done,
his eyes are the final verdict. Normal font, NO AI look. Login page
UNTOUCHED. **Round-5 indigo palette STAYS** — the login-vs-dashboard
colour decision is still pending with him (2026-12-01 13:39 he
DECIDED: login dark + side fill, animation unchanged — queued AFTER
round 7, same repo). The 10/10 is polish WITHIN indigo:
contrast, accent discipline, hover/active states, status colours
always with labels. Do NOT switch the dashboard to gold on your own.

HRM anatomy reference (Worktail, shared 2026-12-01 13:27,
`~/workspace/user/files/1796110054947_1_8kdb.jpg`) — APPROVED for this
round 2026-12-01 13:31 ("হ্যাঁ, round 7-এ ঢুকিয়ে দাও"). Layout and
structure ONLY: light cream theme and orange accent are NOT taken
(dashboard stays dark indigo); top nav is NOT taken (DevAtlas keeps
the left sidebar).

## Sidebar deep-think (decided, with evidence)

Checked live before deciding (2026-12-01, Neon via backend venv):
incidents 0 rows, deploys 0 rows, checks 601 rows (all in the last
24 h, 2 distinct days, routine 30 s ticks). No incident endpoints
exist; the poller only computes consecutive_failures, never opens
incidents (Batch 4); no integrations exist (Batch 5).

- **Activity as a nav item: REJECTED.** The Overview rail
  (ActivityFeed: latest check per project, 8 rows) already covers
  "latest activity". There is no status-change event model — a
  /activity page would duplicate the rail with the same 8 projects'
  latest checks. No genuine need.
- **Deploys as a nav item: REJECTED.** 0 deploy rows, no integrations.
- **Incidents: stays Soon** (Batch 4).
- **Decision: keep the 4 items** (Overview, Projects, Incidents,
  Settings) and add Monitor / Manage section micro-labels so the
  sidebar reads organised instead of sparse. No fake or Soon links
  just to fill space.

## Scope

1. **KPI mini-visuals (HRM)** — each of the 6 KPI tiles gets a small
   real-data visual in the icon slot (the round-6 icon tile is
   replaced; the label already carries the meaning, and the visual
   carries more information than the icon). All inline SVG, no new
   deps:
   - Live: ring of avg 24h uptime % (real; badge dropped — the ring
     carries the number; "–" when no project has an uptime).
   - Slow: mini bars of the slow projects' latest response ms
     (max 5), with a threshold tick at the slow threshold when the
     max exceeds it. Badge stays (names the slowest).
   - Down: mini bars of consecutive failures per down project
     (max 5). Badge stays.
   - Unverified / No live URL / Local only: 10-dot grid, filled =
     the tile's count (a family visual for the three grey state
     tiles).
2. **Highlighted bar (HRM)** — in ResponseBarChart the single slowest
   project renders at full accent strength; all other bars stay at
   55%. The round-5 rule is kept: only a slow VALUE label is amber.
   Footnote text updated.
3. **Bottom row of 3 lists (HRM)** — on the Overview tab, below the
   project grid, a 3-column row of real lists; the right-rail
   ActivityFeed moves here as the third column and the project grid
   goes full-width (sm 2-col, lg 3-col):
   - Needs attention — down projects with consecutive failures
     (real poller data; honest "Nothing down right now" empty state).
     NOT labelled "Incidents" — Batch 4's incident model does not
     exist yet.
   - Not monitored — projects with no live URL or local-only (real;
     honest empty state).
   - Recent activity — the existing ActivityFeed, unchanged.
   - "Recent deploys" was the brief's suggested third list — it has
     NO data (0 deploy rows), so it is replaced by "Not monitored".
4. **Greeting + date-range pill (HRM)** — a real date-range pill next
   to the period selector showing the actual range for the selected
   period (e.g. "24 Nov – 1 Dec"), computed client-side from
   periodDays.
5. **Polish** — cards brighten their hairline on hover (.glass:hover
   in index.css; .glass-down keeps its red left edge and lifts its
   background instead); list rows get a hover background. Spacing and
   type scale unchanged (already audit-clean). Focus-visible rings
   already global; skeleton loading already exists.
6. **Code-split Analytics/Recharts** — lazy-load AnalyticsTab and
   ResponseBarChart with Suspense skeletons. Baseline dist JS is
   1,013,745 bytes (round 6). If the split is flaky in screenshots
   or the entry chunk does not shrink, revert it and say so.
7. **Analytics v2 re-shoot (round-6 leftover)** — the trend chart's
   fresh screenshot never arrived (laptop went down mid-transfer).
   Re-shoot the Analytics tab with a full-load condition wait using
   the round-6 CDP script as a base, read the shot yourself, confirm
   the response-time trend line renders with real data; fix if
   genuinely broken (never fake data). Save as
   `analytics-1440-v2.png` in `~/workspace/devatlas-round6/shots/`.
   Re-shoot Projects only if you change it (its v2 shot is already
   verified good).

## Constraints

- NO `npm install`, no new packages. If a dependency is genuinely
  needed, STOP and report it.
- Stop the Vite dev server before ANY file upload to the laptop;
  restart the frontend right after.
- Backend security is AUTOMATIC; no backend changes in this round
  (none needed — every number above already comes from the overview
  payload). Backend tests must still pass.
- Verify like round 6: backend tests green, `npm run build` green,
  fresh screenshots read BY YOU (desktop 1440 + mobile 390), 0 console
  errors. Commit + push via the established pattern (Python/HKCU
  token, askpass in %TEMP% only, explicit `git add` paths, never print
  the token).

## Verification + fixes (2026-12-01)

- **Backend tests: 60/60 passed** (16.16s; warnings are pre-existing
  deprecation notices). Backend untouched this round.
- **Build green** (tsc + vite, ~7-8s): entry **400.22 kB** (was
  1,013,745 bytes in round 6), recharts chunk 462.02 kB,
  framer-motion 143.45 kB, AnalyticsTab 6.46 kB, ResponseBarChart
  3.46 kB, CSS 39.33 kB. No more 500 kB warning. Same total bytes --
  the entry (what blocks first paint) is down ~60% and vendor
  chunks cache independently. Why lazy alone was not enough: the
  Sparkline (statically imported by every ProjectCard) also uses
  Recharts, so Rollup kept it in the entry until manualChunks split
  it out.
- **Verification** (shot-verify-r7.mjs, real Chrome via CDP, API
  login, run on the laptop): API summary Live 4 / Slow 1 / Down 1 /
  Unverified 0 / No live URL 3 / Local only 1 (10 projects); DOVIRA
  latest 4535 ms; checks90 77 measured (2026-11-30: 60, 2026-12-01:
  17). Console errors: []. All 5 screenshots read by the agent:
  overview-1440, overview-lists-1440, analytics-1440-v2,
  overview-390, sidebar-collapsed-1440.
- **Analytics trend VERIFIED rendering with real data** (DOVIRA
  4.5 s, 30 Nov -> 1 Dec, areaPaths 2) -- the round-6 leftover is
  CLOSED. Fresh shot saved as analytics-1440-v2.png in
  ~/workspace/devatlas-round6/shots/ (and in shots-round7).
- **Fixes found during verification:**
  1. KPI footer badges overflowed narrow tiles ("slowest DOVIRA ·
     4.4 s" / "Swift Logistics · 50" broke out of the card's right
     edge, desktop AND mobile) -- footer is now flex-wrap; the badge
     drops to a second line and the grid row stretches, so the band
     stays uniform.
  2. Analytics XAxis last tick clipped ("1 Dec" rendered "1 De") --
     AreaChart right margin 8 -> 24.
  3. Suspense fallbacks used bg-surface, invisible inside a glass
     card (the collapsed-sidebar shot first showed an empty chart
     card) -- fallbacks now bg-panel-2 so the loading block reads.
     The shot script now also waits for the chart surface before
     shooting the collapsed sidebar.
  4. Date-pill probe regex required exactly 3-letter months ("Sept"
     is 4) -- the pill always rendered; regex fixed to
     [A-Za-z]{3,4}. Pill confirmed: "3 Sept – 1 Dec".
  5. Duplicate aria-label "Needs attention" (attention banner +
     Needs-attention list) -- banner renamed "Attention".
  6. Mobile horizontalOverflow: true is a 1 px artifact
     (scrollWidth 391 vs 390). A targeted probe found 0 elements
     wider than the viewport and the 390 px shot shows nothing cut
     off -- not a real overflow.
- **Deviations from scope:** none beyond what scope item 3 already
  records ("Recent deploys" replaced by "Not monitored" -- 0 deploy
  rows exist). Login page untouched. No new packages, no npm
  install.
