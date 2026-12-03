# Batch 4 — tasks

## Backend
- [x] Migration 0004: incident status/trigger/ack/resolution/escalation + index
- [x] `app/incidents.py`: evaluate() lifecycle (open 2×down / 3×slow, escalate, auto-resolve, manual-resolve guard)
- [x] Poller write_check evaluates incidents in the same transaction
- [x] Endpoints: list / summary / detail / acknowledge / resolve (owner-scoped, rate-limited, audited)
- [x] Backfill script (replay checks; skips local-only projects)
- [x] Tests: 14 new (74 total green)

## BoardUI foundation
- [x] Theme + typography + table CSS ported; accent ramp → DevAtlas indigo; dark tokens → slate values
- [x] Component closure copied (21 files): notification-center, stat-cards, table, pagination, segmented-control, skeleton, badges, buttons, toast, notification, tooltip, avatar, foundations, cx
- [x] `@/` alias (Vite + tsconfig); deps react-aria-components, @remixicon/react, motion, tailwind-merge
- [x] Overview / Login regression screenshots clean

## Frontend
- [x] Incidents page: stat cards, segmented + project filters, active feed, history table, skeletons, empty states
- [x] Incident actions: resolve / acknowledge / check now / open project, BoardUI toasts
- [x] Sidebar Counter badge + collapsed dot; mobile Incidents link with badge
- [x] incidentsApi client + incident display helpers
- [x] Soon placeholder removed (route fulfilled)

## Verification
- [x] pytest 74/74; frontend build green; 0 console errors
- [x] Live probe: backfill on Neon + UI lifecycle (open → ack → recovery) with cleanup
- [x] Screenshots: Incidents / Overview / Login, desktop + 390 px; design iteration pass done
- [x] Commit + push

## Deferred
- [ ] Daily-summary email (later batch)
- [ ] Incident detail timeline UI (API ready)
- [ ] Resolve-note UI
- [ ] Per-project slow thresholds
