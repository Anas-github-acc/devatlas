# DevAtlas login redesign — tasks & notes

## Status
- DONE 2026-12-01 (round 6, login page only). Login page rebuilt to the
  emerald-and-gold auth design from the Instagram post by code_and_craft.dev
  (https://www.instagram.com/p/DgKiOfZCNj3/, "Login page Part 3", 25 Nov 2026).
- No backend change, no dashboard change, no auth-logic change.

## What was built
- `frontend/src/pages/AuthPage.tsx` — single card; both routes render it, so
  React keeps it mounted and the curtain animates on mode switch. All auth
  flows kept: sign-in, TOTP, forgot-password, register + email-verify,
  resend. Email field (not Username). Old `Login.tsx` / `Register.tsx`
  deleted.
- `frontend/src/pages/Auth.css` — tokens, geometry, motion, responsive,
  reduced-motion for the auth pages only.
- `frontend/src/pages/ResetPassword.tsx` — restyled to the same shell,
  logic unchanged.
- `frontend/index.html` — Playfair Display (600/700 + italic 600) +
  Plus Jakarta Sans (400–700) added to the Google Fonts link.

## Spec correction (2026-12-01, found during screenshot review)
The visual spec in `~/workspace/devatlas-template-review/login-emerald-gold-spec.md`
was extracted from the post's video and had wrong measurements. The first build
followed it exactly and the register state came out broken: the info text
crossed the diagonal and the copy was half-invisible (near-white on porcelain).
The post links its free code — github.com/code-and-craft-dev/Login-Page-3 —
and the values were corrected against that repo (read-only inspection;
nothing copied, run, or installed from it):
- Shell max-width 840px (spec: 780px); card height 510px (spec: 460px).
- Shapes 920px wide (spec: 880px); shape1 640px tall (spec: 680px); shape2
  left 205px (spec: 185px), 700px tall (spec: 660px), active skewY(-41deg)
  (spec: -42deg).
- Info panels 45% wide (spec: 44%) and VERTICALLY CENTRED
  (justify-content: center). The spec's bottom-anchored layout put the text
  where the diagonal is furthest left; centring puts it where the diagonal
  is furthest right. This is the fix for the register legibility.
- Paddings: form login 0 54px 0 46px (spec: 0 40px 0 42px); form register
  0 46px 0 58px (spec: 0 42px 0 52px); info login 0 42px 92px 88px (spec:
  0 38px 88px 72px); info register 0 88px 92px 42px (spec: 0 72px 88px 38px).
- Form title 31px (spec: 30px); button 46px, margin-top 26px, 14.5px/0.06em
  (spec: 44px/24px/14px/0.05em); input box 50px, margin-top 18px
  (spec: 48px/16px).
- Gold heading gradient #fbf0ce 0%, #e1bd5c 45%, #f7e6b2 72%, #b98e2c 100%
  (spec: 3-stop).
- Register form title is "Register" in the original (spec said
  "Create account").
- Page background #f8f7f4 with two radial glows (gold 18% 20%, emerald
  82% 80%) (spec: #f8f7f6, one glow).
- Mobile: card min-height 490px (spec: 440px); form padding 40px 28px 34px
  (spec: 30px 26px 32px); plus the top emerald-gold accent bar (spec
  omitted it).
- Curtain: 0.95s with reversed delays (shape 0.52s / active 0.16s; shape2
  0.14s / active 0.5s) (spec: 0.9s, 0.1s).
- The settled diagonals were pixel-measured against the computed transform
  geometry in both states and match exactly.

## Deliberate deviations from the original
- Panel transitions are at the panel level (opacity 0.45s, transform 0.55s,
  ±32px, 0.35s stagger) instead of the original's per-element .anim cascade
  (translateX ±115% + blur, staggered per element). Simpler; the curtain +
  stagger read the same. The per-element cascade is a possible refinement.
- No password eye-toggle and no toast (demo extras in the original; the old
  DevAtlas pages didn't have them).
- No input icons (the original has SVG icons; the 36px right padding is
  kept for the geometry).
- Info copy is DevAtlas-flavoured ("Sign in to see all your projects in one
  view." / "Create your account in seconds and start monitoring.") instead
  of the original's longer copy.
- Gold badge reads "DevAtlas" (original: "Imperial Suite"); brand row
  (logo + DevAtlas) kept in the form instead of the original's
  "Member Access" / "New Membership" eyebrow.
- Error/note boxes use quiet red/emerald tints (no error colour in the
  original).
- Known quirk, faithful to the original's geometry: in the register state
  a small emerald triangle shows at the card's bottom-right corner — the
  porcelain parallelogram's bottom edge cuts that corner. It is in the
  original too (same values), not a bug in this build.

## Verification (2026-12-01)
- Frontend build green (`tsc -b && vite build`, 464 modules, JS 477.08 kB).
- Backend tests 59/59 passed (no backend change).
- Screenshots read (VM `~/workspace/devatlas-round6-login/`):
  login-1280.png, register-1280.png, login-390.png, overview-after-login.png.
  0 console errors on desktop and mobile.
- Login end-to-end via the page: filled the form, submitted, navigated to
  Overview (/). Register flow: not executed end-to-end (would create a real
  account); the form + verify step are the same code paths as before, only
  restyled.
- Dashboard Overview unchanged (round-5 indigo/slate), verified in the
  post-login screenshot.

## Open (not this task)
- The `frontend/package.json` + `package-lock.json` Recharts changes from
  the paused round-6 dashboard agent are still uncommitted — deliberately
  left out of this commit.
- Landing page (`/`, `/login`, `/signup`, `/app` routes) is separate work;
  research is in the deep-research report, not built here.
- Profile picture still needs Khalid's photo (sidebar NavUser slot).
