# Project Status

**Updated:** 2026-12-03
**Current Phase:** R2 Android lab COMPLETE + **Direct PromptPay installment collection** (D-095) + **branch-scoped applications/contracts** (D-096). Next: deployment setup and external validation; R3; iOS BLOCKED.
**Branch:** `develop`  
**Codebase:** NestJS backend R0–R1f + R2 Android lab + Stripe gateway; Merchant Web; Customer Android; CI on push/PR (sandbox payments)

## Summary

R0–R1f delivered. R2 Android lab closed (D-068). Stripe PromptPay remains available for MDM/platform sandbox (D-069); D-095 adds tenant-configured direct PromptPay QR for installment collection with staff-confirmed settlement. D-096 scopes staff application, contract, and contract-payment access to assigned IMEI branches. OTP SMS is **BLOCKED** until vendor keys; production DO/financing-lock claims remain unverified. Omise, refunds, and iOS MDM remain incomplete/BLOCKED.

## Completed

- Phase 0 product discovery + sign-off
- Decisions through D-096 (`DECISION-LOG.md`)
- R0–R1f as previously recorded
- R2 Android Phases 1–4 lab + `R2-P4-010` recovery closeout
- D-095 direct PromptPay QR installment collection, OWNER payment settings, and migration
- D-096 branch-scoped application/contract and staff contract-payment APIs
- `.github/workflows/ci.yml` for backend + merchant-web + customer-android

## In Progress / Next

- **R3** SaaS operations (Super Admin, billing separation, reporting, hardening) — LINE sandbox P0 done; production LINE BLOCKED
- **Human / external:** Apple ABM + MDM vendor before Phase 5; multi-SKU / Zero-touch lab (`DM0-001`) still BLOCKED without additional hardware
- **Deployment:** apply migration `20261202150000_tenant_promptpay_config` and configure each shop before using direct installment QR collection
- Optional Pad E2E of policy approval queue (not required for Android lab complete)

## Follow-ups

- Full USER-ROLES permission matrix remains deferred (D-092)
- Production Omise/Opn adapter (BLOCKED on credentials)
- SMS OTP adapter (BLOCKED)
- Phase 5–6 iOS MDM lab (BLOCKED on Apple)
- Phase 7 commercial validation / security review for device

## Blocked

- External integrations remain BLOCKED until credentials/hardware
- Production DO/MDM/financing lock claims

## Next Session Entry Point

1. `docs/roadmap/CURRENT-PHASE.md`  
2. `docs/project-management/MASTER-EXECUTION-PLAN.md`  
3. R3 backlog / Super Admin slice (if continuing SaaS)  
4. Or Phase 5 iOS only after ABM + vendor MDM credentials  
5. Lab phones only with explicit wipe approval  

## Do Not

- Scaffold remaining apps in one shot
- Mark device/payment integrations production-ready without validation
- Claim live Omise, SMS OTP, refunds, or device unlock from unverified webhooks
- Claim production Device Owner / MDM / financing lock
