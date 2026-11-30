# DevAtlas redesign round 4 — Linear indigo (2026-12-01)

Khalid: the teal "valo lagtese na" — use another combination that will
look good; the choice is the agent's. Decided: **Linear-style indigo**.

## Decided colour system (deep-research report, Part 1 §1/§6/§7)

- Accent: indigo/violet **#5E6AD2** (Linear primary), hover **#828FFF**
  for text/link/nav/focus. Interactive ONLY.
- Filled-button hover is deepened **#4F58B8**, not #828FFF: white text
  on #828FFF is ~3.4:1 (below AA 4.5:1); on #5E6AD2 ~4.7:1, on #4F58B8
  ~5.4:1. Documented judgement call, not a deviation from Linear.
- Canvas: slate-950 **#020617** (round 3's slate-900 was one step too
  light). Sidebar darkest **#010409**, cards slate-900 **#0F172A**,
  raised slate-800 **#1E293B**. Hairlines white/8, white/15 strong.
- Status set UNCHANGED: live emerald, slow amber, down red, unverified
  neutral slate — always with label/icon.
- Logo: ring + dots teal → indigo #5E6AD2 (star stays white); logo bg
  #020617, favicon bg #020617.
- Typography UNCHANGED from round 3 (Inter + JetBrains Mono, same scale).
- Why indigo: Linear's indigo is the reference premium dev-tool look;
  it never collides with the emerald/red/amber status set (teal did);
  DevAtlas gets its own identity instead of reusing Rung's teal.

## Research §7 items applied in this round

1. Solid surfaces instead of glass everywhere except overlays/modals
   (blur ~5px there only, opaque fallback). `.glass` is now solid.
2. Status donut → horizontal stacked bar (StatusMixBar.tsx). Donut
   deleted — angle/area are judged poorly; length is the accurate
   channel.
3. 90-day uptime strip per project card (UptimeStrip.tsx), from a new
   backend endpoint GET /projects/{id}/uptime-days?days=90
   (poller.uptime_days: per-day up/partial/down/none from real check
   rows; "none" days are honest gaps, never fake green).

## Verification checklist

- [ ] npm run build green
- [ ] backend pytest 49/49 (+3 new uptime-days tests)
- [ ] 4 shots read (1440, 390, full, reduced-motion), 0 console errors
- [ ] Commit + push, working tree clean
- [ ] Khalid's verdict (do NOT call it perfect)

## Process notes

- Push via the cmd `echo`-built askpass chain — the PowerShell
  here-string via SSH stdin FAILS SILENTLY (no output, no commit).
- Stop the Vite dev server before bulk scp uploads (EBUSY crash).
- Restart backend via WMI; kill BOTH uvicorn parent + child.
