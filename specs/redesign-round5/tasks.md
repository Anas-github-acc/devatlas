# DevAtlas redesign round 5 — audit applied (2026-12-01)

Khalid approved applying the verified colour/contrast audit as
round 5. The audit was checked against the real code first (grep +
WCAG math) — one of its claims was WRONG and is NOT fixed here (see
below).

## What the audit got wrong

- "4 greens / 3 reds from screenshot pixels" — FALSE in code. Grep
  proves exactly ONE green (#34D399) and ONE red (#F87171) in
  frontend/src; the extra values are opacity blends in screenshots.
  No multi-green/multi-red fix was attempted. The real strays were
  leftover sky #38BDF8, #16233b, sidebar #010409, heavy down-card bg
  #2B1216 — all removed.

## Verified contrast (recomputed, matches the audit)

- muted #94A3B8 on card 6.96:1 PASS; axis #62748E/#64748B 3.75:1 FAIL
  (small text) → now --text-3; #5E6AD2 as text 3.80:1 FAIL → links
  now --accent-text #828FFF (6.22:1); white on #5E6AD2 4.70:1 (fill
  only, unchanged); ok 9.29 / warn 10.69 / down 6.45 on card.

## Changes

1. Palette consolidation (index.css): the audit's token block is now
   canonical — --color-app/card/raised/border/border-strong,
   --color-text/text-2/text-3, --color-accent-text, --color-ok/warn/
   down/idle, --color-ok-bg/warn-bg/down-bg/idle-bg. Older names
   (navy/surface/panel-2/live/ink/body/muted/accent-bright) stay as
   aliases of the same values. Every hardcoded hex in src is now a
   variable (SVG fills via style + var()). Sidebar = --bg-app with a
   1px --border right edge. `.glass-down` is a normal card + 3px left
   --down border (no red background).
2. Down card: solid card, 3px left border + dot + badge only.
3. Top banner: compact one-line bar on --down-bg —
   "1 down: Swift Logistics (23 failed)" style, live data.
4. Response bar: bars neutral (accent at 55% emphasis); only the
   VALUE text is coloured, and only when the poller classified it
   slow. Slow threshold is shown in the header ("Slow > 2 s").
5. Sparkline: current-status colour, 10% fill below the line.
6. Badge: ONE status badge per card. The "Verified" badge moved to
   the detail page (still shown there + in the modal).
7. Links / small accent text: --accent-text, never #5E6AD2 as text
   (Login/Register/ResetPassword/ProjectDetail/Soon).
8. Chart axis labels: slate-500 → slate-400 (--text-3).
9. Input/button borders: #64748B (--color-faint) unchanged — passes
   the UI 3:1 rule; no change made.
10. Status model (backend migration 0003 + seed + tests):
    - `projects.local_only` (Boolean, server-determined like
      `verified`, never settable via API — create with local_only
      returns 422). Seed sets n8n-master local_only=true.
    - Poller skips local-only projects entirely (due_projects,
      check_url_for → None, check_project → None); no new failed
      checks are recorded for them.
    - Overview buckets: local_only / no_live_url (no URL at all) /
      unverified (has a URL, never checked) / live / warning / down.
      Summary gains no_live_url + local_only; the header tiles, the
      health bar and StatusMixBar count all six, so the numbers stay
      truthful. Overview also returns slow_threshold_ms.
    - Slow threshold: SLOW_MS 5000 → 2000 ms. The audit's catch was
      real: DOVIRA answering in ~4.1 s read as "up" while Slow read
      0. The threshold is now explicit in the UI.
    - check-now on a local-only project answers ok:false with
      "runs locally — not monitored by the poller" (no row written).
    - Detail page gains a "Monitoring" row (Local only / Polled every
      N minutes / No live URL).

## Deliberately NOT in this round

Telegram/Discord/email down alerts, per-card "Check now" button,
search/filter/sort/tags, SSL/domain expiry, maintenance mode, GitHub
last-commit/CI feed, public status page, login 2FA/audit log.
Indigo accent unchanged. Landing page untouched (separate work).
Rung untouched (teal stays).

## Verification checklist

- [ ] backend pytest green (52 baseline + new round-5 tests)
- [ ] npm run build green
- [ ] 4 shots read (1440, 390, full, reduced-motion), 0 console errors
- [ ] Commit + push, working tree clean
- [ ] Khalid's verdict (do NOT call it perfect)

## Process notes

- Push with the ROTATED token (HKCU\Environment\GITHUB_TOKEN,
  "muse-push-2026-12-01", expiry Feb 23 2027) via the Python-via-
  SSH-stdin pattern; askpass.bat in %TEMP% only, never in the repo
  (round 4's token-in-commit incident — never repeat).
- Stop the Vite dev server before bulk scp uploads (EBUSY crash).
- Restart backend via WMI; kill BOTH uvicorn parent + child.
- After deploy: alembic upgrade head on the live DB, then re-run
  seed_projects.py (skips existing rows, sets local_only in the DB).
- DOVIRA flips Live → Slow only on its next probe after the
  threshold change (the bucket reads the latest check row). If the
  shot is taken before the poller re-probes it, force one check-now
  for DOVIRA and note it — a real probe, not invented data.
