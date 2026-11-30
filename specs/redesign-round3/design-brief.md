# DevAtlas — Overview redesign round 3 — design brief + research notes

Khalid's instruction (2026-11-30 ~23:56, replying to the round-2 screenshots):
"colour change koro r ekjon professional developer hisabe thinking koro ki ki
missing time nao research koro then shob skill use kore perfect colour lagao
perfect font shob change koro lagle reserch kortei 1h lagao prb nai" — then:
"take EVEN MORE time if needed — colour combination, style, every single thing
must be right." Research budget open-ended; quality over speed.

## Structural concept (before any markup)

**"Atlas Command" — a Linear-grade dark ops console.** One structural idea:
near-black navy canvas, a darker anchored sidebar, surfaces that step lighter
with elevation, one teal accent used only where action lives, mono type for
data. Not a new layout — a professional system applied to the round-2 layout
(sidebar + charts + cards), because the layout was already what Khalid asked
for; what was wrong was the system underneath it.

## Research actually used

Skills read and applied (not just named): `dashboard-designer` (KPI hierarchy,
comparison-is-comprehension, actionability, minimal ink), `dark-mode-design`
(surface elevation by lightness, desaturate brights, off-white text, hairline
borders), `color-system` (tonal scales, semantic roles, 4.5:1 AA, never
colour-alone), `typography-scale` (modular ratio, weight scale, line-height by
context, micro-label tracking), `web-typography` (workhorse vs moment type,
pairing by contrast, fluid scale, tabular figures, 200 KB font budget),
`premium-web-design` (AI-aesthetic blacklist — NOT applied wholesale: it says
do not trigger for dashboards; Inter is correct for a dev-tool dashboard, and
the "AI look" comes from purple gradients + generic structure, not Inter),
`ui-design-system` (token generation, 8pt grid, radius vocabulary).

Web research: Linear / Vercel design tokens (near-black canvas #08090A–#0F1011,
surface ladder #141516 → #1C1C1F → #23252A, hairline white 5–8% borders,
Inter Variable with tight tracking −0.01em…−0.022em, weights capped 400–590,
mono reserved for technical metadata, ONE accent used sparingly, primary
buttons near-white-on-black — never a coloured fill for every action);
2025–2026 dark-dashboard guides (layered darkness, elevation by lightness not
shadow, desaturated semantic colours, OKLCH thinking, single saturated accent
in a desaturated system).

The 5 reels watched 2026-11-30 23:40 (notes in MEMORY.md DevAtlas line):
Code & Chill PM dashboard (dark Time Tracker, count-up KPIs, chart tooltip);
Atelier (light/dark pair, editorial headline, black hero card); Code XR V14
("Good morning" greeting, single hero number, one accent sparingly); Code XR
Glassy V2 (hover-lift y:-5); Code XR V22 (dark teal splash, pastel
collections, team workspace). Round 3 applies the V14 greeting + hover-lift;
the hero-number idea is answered by giving the KPI band real context instead
of a fifth number (see below).

## Professional audit of round 2 (what was actually wrong)

1. **Two primary buttons.** Refresh + Add project were both solid teal.
   Rule: one primary action per view. Refresh is now secondary/ghost.
2. **Accent doing too many jobs, and colliding with success.** Teal #2DD4BF
   was buttons + chart bars + nav + links + focus — and it sits one hue away
   from emerald success #34D399, so "live" and "brand" blurred together.
   Fix: teal is now the interactive accent only; live/healthy is emerald
   everywhere (tiles, donut, bar chart, sparklines, badges).
3. **Neon accent on dark.** #2DD4BF as a full button fill reads neon
   ("developer portfolio" look per the premium skill). Fix: button fills use
   deepened teal #14B8A6 (teal-500) with dark-teal text #042F2E (~7:1);
   bright #2DD4BF is reserved for text/links/active states/focus.
4. **No surface ladder.** Canvas, sidebar and cards were all ~the same navy;
   elevation came from shadows, which barely read on dark. Fix: sidebar one
   step DARKER than canvas (#0B1220, Linear pattern — the shell anchors the
   page), cards one step lighter, hairline #1E293B dividers, borders
   white/8%. Elevation by lightness, not shadow.
5. **Flat type scale.** Page title 24px = KPI number 24px = donut centre
   24px; every section title text-base semibold; labels all text-xs muted.
   Fix: real scale — title 28px/−0.02em, section titles 15px, KPI numbers
   32px tabular, micro-labels 11px/600/uppercase/0.08em tracking, data in
   JetBrains Mono 13px, body #CBD5E1 (new secondary tier) vs muted #94A3B8
   (tertiary only) vs faint #64748B (axis labels).
6. **No skeleton loading.** Loading was plain "Loading projects…" text.
   Fix: skeleton blocks (animate-pulse) for the KPI band, analytics and
   cards — a spinner would be worse; a skeleton is the pro pattern.
7. **KPI tiles had no context.** "4 Live" of what? Dashboard rule:
   comparison is comprehension. Fix: Live "of 10 projects", Down "worst:
   n8n-master · 17 failed" (real), Slow "none right now", Unverified
   "never checked" — all derived from the overview payload, nothing
   invented.
8. **Chart bars floated without a track, and live bars were brand teal.**
   Fix: faint white/4% track behind every bar (scale reads at a glance),
   live bars emerald (semantic), mono value/axis labels.
9. **No visible keyboard focus.** Fix: global `:focus-visible` ring in
   bright teal, plus rings on both button styles.
10. **Logo vs UI mismatch.** The logo mark was sky-blue #38BDF8 while the
    UI accent went teal in round 2. Fix: logo ring + dots recoloured to
    teal #2DD4BF (star stays white, tile stays navy). Sky #38BDF8 is kept
    in the system as the INFO colour, so the logo's blue still has a role.

## What was deliberately NOT changed

- Layout (sidebar, analytics, cards grid, feed) — Khalid asked for this
  layout in round 2; round 3 is the system underneath it.
- Teal as the brand accent — Khalid himself picked this teal for Rung
  (2026-11-28); changing it again would discard his own choice. It was
  deepened and disciplined, not replaced.
- Inter as the UI face — correct for a developer tool (Linear/Vercel/GitHub
  all use Inter-class neo-grotesques). Character comes from the mono data
  face + the scale, not from a display serif (wrong for a dashboard).
- No gradients anywhere (standing rule). No emoji anywhere.
- Real data only: down/never-checked = "No data", never invented.
- NOT in this round: profile picture (needs his photo), AI features (later
  batch), incidents/integrations/detail pages (other batches).

## Token system (frontend/src/index.css @theme)

- Canvas #0F172A · sidebar #0B1220 · surface #141E33 · panel #16233B ·
  panel-2 #1B2A44 · line #1E293B (was #26374F — subtler hairline)
- Text: ink #F8FAFC · body #CBD5E1 · muted #94A3B8 · faint #64748B
- Accent: #14B8A6 fills · #2DD4BF bright (text/links/active/focus) ·
  accent-ink #042F2E (text on fills) · accent-2 #22D3EE (secondary)
- Info: #38BDF8 (logo blue) · Semantic: live #34D399 · warning #FBBF24 ·
  down #F87171 · unverified #94A3B8
- Type: Inter (UI) + JetBrains Mono (data/metadata) · radii 6px / 12px /
  pill · 8pt spacing grid · `.tnum` tabular-nums utility

## Verification (done 2026-12-01 ~00:10)

- [x] `npm run build` green (tsc + vite, 463 modules, JS 472.81 kB)
- [x] backend pytest 49/49 (frontend-only change; 35 warnings pre-existing)
- [x] CDP screenshots, settled, 0 console errors: 1440 + 390 +
      full-page + reduced-motion — all four READ. Greeting eyebrow,
      28px title, one primary button, KPI context lines, emerald bars
      with tracks, mono data type, darker sidebar, teal logo all render.
      Live data at shot time: 5 live / 0 slow / 2 down / 3 unverified
      (Canvix back Live at 178 ms after its 23:58 restart).
- [x] Commit + push to github.com/Khalid635/devatlas.
