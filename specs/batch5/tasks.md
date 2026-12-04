# Batch 5 — tasks

## Backend
- [x] Migration 0005: integration sync columns + deploy external_id
- [x] Migration 0006: align 0001 table shapes with models (drift fix)
- [x] `app/integrations.py`: GitHub sync (repo snapshot), Render sync (deploy upsert), serializers
- [x] Config: GITHUB_TOKEN (env + HKCU fallback), RENDER_API_KEY slot
- [x] Endpoints: get / github sync / render sync / set service (owner-scoped, rate-limited, audited)
- [x] Tests: 11 new (85 total green)

## Frontend
- [x] IntegrationsPanel on project detail (GitHub card, Render card, deploy list)
- [x] Honest states: no repo, not configured, needs service ID, sync error
- [x] Sync toasts (live update), skeletons
- [x] integrationsApi client

## Verification
- [x] pytest 85/85; frontend build green
- [x] Live probe: Rung GitHub sync real data; Render not_configured
- [ ] Screenshots reviewed (Rung detail, toast, no-repo state)
- [ ] Commit + push

## Deferred
- [ ] Render API key (Khalid: create + .env + restart) → then set service IDs
- [ ] Scheduled background sync
- [ ] Per-project encrypted keys
- [ ] GitHub Actions status; Vercel/Neon providers
