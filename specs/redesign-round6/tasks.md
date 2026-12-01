# DevAtlas redesign round 6 — template ideas (2026-12-01)

Khalid approved adding ALL the template-review ideas (2026-12-01 09:26,
"Ai shob gulo add korbi"). Source: `~/workspace/devatlas-template-review/brief.md`
(14 repos, reference clones only — no template code copied wholesale).

## Scope (all of it, one round)

1. **Recharts** — replace hand-rolled SVG in `ResponseBarChart.tsx` and
   `Sparkline.tsx` with Recharts `BarChart` / `AreaChart` + tooltips.
   Keep the round-5 audit rules: bars neutral (accent 55%), only the
   slow VALUE label amber, "Slow > 2 s" in the header, no-data rows
   never invented (listed as text, not fake bars). Recharts 3.11.3 was
   already installed (uncommitted) by the paused round-6 agent.
2. **Overview / Analytics tabs** — a Tabs row under the greeting.
   Overview keeps the current dashboard; Analytics is the home for
   response-time trends (Recharts area chart, bucketed medians from
   real checks), slowest-projects ranking, and per-project uptime
   history for the selected period.
3. **Period selector 7d / 30d / 90d** — one segmented selector driving
   the whole page (slash-admin style): card uptime strips, Analytics
   charts, Analytics uptime %. Backend support VERIFIED in code:
   `GET /projects/{id}/uptime-days?days=1–90`,
   `GET /projects/{id}/uptime?hours=1–720`. The trend chart needs
   check rows in a window, so `GET /projects/{id}/checks` gains a
   `since` (ISO 8601) param — the only backend change, with a test.
   `checks?limit` clamp raised 100 → 1000 for the window fetch.
4. **Collapsible icon sidebar + NavUser footer** — sidebar collapses
   to a 64px icon rail (persisted in localStorage), NavUser footer
   with avatar + email + Sign out. Avatar is INITIALS (no photo from
   Khalid yet — never invent or fetch one).
5. **Command palette (Cmd+K)** — custom lightweight implementation
   (no new dependency; cmdk is Next-flavoured). Jump to a project,
   run check-now, navigate to Overview/Projects/Incidents/Settings.
   Global Cmd/Ctrl+K, arrows + Enter, Esc closes. Check-now results
   refresh the Overview via a `devatlas:refresh` window event.
6. **Polish**
   - Count-up KPI numbers: ALREADY LIVE (`CountUp.tsx`, used in all
     6 tiles since an earlier round) — verify visually, no new code.
   - KPI trend badge + footer: icon tile per tile (square-ui style),
     footer line as a designed element, outline badge with a real
     value (Live: avg 24h uptime; Slow: slowest response; Down:
     worst consecutive failures). A vs-previous-period delta badge is
     NOT computable from the current payload — deferred to Batch 6
     (needs historical summaries), never faked.
   - TanStack Table: install `@tanstack/react-table`; `/projects`
     becomes a REAL table (sortable columns, status filter, search)
     from the overview payload — the audit's search/filter/sort item,
     delivered now for Projects. `/incidents` stays the honest Soon
     page (Batch 4 — no incident data exists yet).
   - Hairline-grid card treatment: try as a variant on the project
     grid (`gap-px` + hairline background, borderless cards); keep
     only if the screenshot reads better than the current gaps.
   - Update banner: pulsing dot + one-line text + "View incidents"
     button (links to /incidents).

## Deliberately NOT in this round

- Login page (emerald & gold, commit 58c07da, approved) — untouched.
- Landing page — separate work; the brief's section order applies
  when it is built, not here.
- Palette / retheme — the colour decision is still pending with
  Khalid; the round-5 indigo audit palette is unchanged.
- Batch 4 incidents history, Batch 5 GitHub sync, Batch 6 detail
  graph (the Analytics trend chart is the overview-level trend, not
  the per-project detail graph), Batch 7 local agent.
- Wholesale shadcn migration, ApexCharts, Ant Design, Bootstrap,
  fake `Math.random()` data — never.

## Verification checklist

- [ ] backend pytest green (59 baseline + new `since` test)
- [ ] npm run build green, 0 console errors
- [ ] shots read (1440 + 390, Analytics tab, collapsed sidebar,
      command palette, Projects table, reduced-motion)
- [ ] Commit + push, working tree clean
- [ ] Khalid's verdict (do NOT call it perfect)

## Process notes

- Push with the ROTATED token (HKCU\Environment\GITHUB_TOKEN,
  "muse-push-2026-12-01", expiry Feb 23 2027) via the Python-via-
  SSH-stdin pattern; askpass.bat in %TEMP% only, never in the repo.
- Stop the Vite dev server before bulk scp uploads (EBUSY crash);
  restart via start-frontend.bat. Restart the backend via WMI after
  the main.py change (kill BOTH uvicorn parent + child); verify with
  a DB-backed probe (login via API + overview), not health-only.
- Line endings: ProjectCard.tsx, ProjectForm.tsx, client.ts are CRLF
  — match each edited file's endings.

## Resume fixes (2026-12-01, after Khalid's go-ahead)

- **TanStack v9 → v8 pin:** unpinned `npm install @tanstack/react-table`
  pulled **v9.3.1**, whose API broke the v8-style code
  (`getCoreRowModel`/`useReactTable` gone, `TableFeatures` constraint).
  Pinned `@tanstack/react-table@^8.21.3` — the stable API the code and
  the template review target. `npm install` exit 0; esbuild's
  postinstall was blocked by npm again (allowScripts warning, never ran).
- **Stale Vite dep cache:** the dev server was started while v9 was
  installed, so `.vite/deps` kept v9's bundle and the page rendered
  blank (`getCoreRowModel` not exported). Fix: restart Vite after any
  dependency change so it re-optimizes.
- **Headline lag:** the subtitle showed "Loading…" until the whole
  overview waterfall finished (overview + 10× checks + 10×
  uptime-days), seconds after the tiles rendered. Now it shows the
  headline as soon as `summary` exists; "Loading…" only while no data.
- **Down-tile badge clip:** `worst Swift Logistics · 50 failed` (32
  chars) overflowed the tile and clipped. Shortened to
  `worst Swift Logistics · 50` — the Down tile + Failed column carry
  the meaning.
- **Bundle size note:** production JS grew 476 kB (round 5) → 1014 kB
  (Recharts + TanStack in the main chunk; Vite chunk-size warning).
  Not a blocker for this round; code-splitting the Analytics/Recharts
  chunk is a follow-up candidate.
