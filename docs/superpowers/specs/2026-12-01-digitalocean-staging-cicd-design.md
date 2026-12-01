# DigitalOcean Staging CI/CD Design

**Date:** 2026-12-01  
**Status:** Approved (brainstorming) — implementation plan `docs/superpowers/plans/2026-12-01-digitalocean-staging-cicd.md`  
**Parent:** Ops / production readiness pack (`PRODUCTION-DEPLOY.md`, D-069)  
**Non-claim:** Staging host ≠ production Device Owner, financing lock, or live Omise

## Goal

Ship a **staging** environment on DigitalOcean App Platform where push/`merge` to `develop` runs existing GitHub Actions CI, and **only after CI passes** deploys:

- Nest API → `https://api-dev.mb-pay.net`
- Merchant Web (+ DPC APK at `/dpc/app.apk`) → `https://dev.mb-pay.net`

Production later reuses the same method (clone app + branch/`main` + secrets/domains).

## Decisions

| ID | Decision |
|----|----------|
| Hosting | DigitalOcean **App Platform** (one-click ops; no Droplet/K8s for this slice) |
| Orchestration | **GitHub Actions gates deploy** (not native App Platform deploy-on-push) |
| Branch | Staging tracks **`develop`** |
| Scope | API + Merchant Web + DPC APK under web path |
| Domains | `api-dev.mb-pay.net`, `dev.mb-pay.net` |
| DPC URL | `https://dev.mb-pay.net/dpc/app.apk` |
| Data stores | Managed Postgres + Managed Redis (connection strings as App env) |
| APK in git | **No** large APK committed; CI downloads a pinned GitHub Release asset into the web image/build |

## Non-Goals

- Production App Platform app / `main` auto-deploy (same pattern later)
- Droplet, DOKS, or Terraform in this slice
- Building Android DPC inside deploy workflow (consume published release APK)
- Claiming live payments / Device Owner / financing lock from staging alone
- Committing live secrets or `.env` with keys

## Architecture

```text
GitHub develop
    │
    ▼
ci.yml (backend, merchant-web, customer-android)
    │ all green
    ▼
deploy-staging.yml
    ├─ build/push mip-api:<sha> → DOCR
    ├─ download DPC APK → merchant-web public/dpc/app.apk
    ├─ build/push mip-merchant-web:<sha> → DOCR (nginx static)
    └─ doctl apps create-deployment (App ID)
            │
            ▼
App Platform (mip-staging)
    ├─ PRE_DEPLOY job: prisma migrate deploy (api image)
    ├─ service api     → api-dev.mb-pay.net  health: /api/v1/health/ready
    └─ service web     → dev.mb-pay.net      serves / and /dpc/app.apk
            │
Managed Postgres + Managed Redis
```

## Components

| Unit | Responsibility |
|------|----------------|
| `.github/workflows/deploy-staging.yml` | After CI on `develop`, build images, trigger App deploy |
| `infrastructure/digitalocean/app-staging.yaml` | App Platform spec (services, domains, job, health) |
| `apps/merchant-web/Dockerfile` | nginx image with Vite `dist` + `/dpc/app.apk` |
| `docs/operations/STAGING-DEPLOY.md` | One-time DO/DNS/secrets + rotate DPC runbook |

## Pipeline

1. `push` to `develop` runs workflow `ci` (`.github/workflows/ci.yml`, jobs unchanged).
2. `.github/workflows/deploy-staging.yml` runs on `workflow_run` of `ci` completed for branch `develop`, only when `conclusion == success`.
3. Build API from `backend/Dockerfile`; push `registry.digitalocean.com/<registry>/mip-api:<git-sha>` and `:develop`.
4. Download APK from `DPC_APK_DOWNLOAD_URL` into `apps/merchant-web/public/dpc/app.apk`.
5. Build merchant-web nginx image; push `mip-merchant-web:<git-sha>` and `:develop`.
6. `doctl apps create-deployment $DIGITALOCEAN_APP_ID --force-rebuild`.
7. App Platform pulls `:develop` images; PRE_DEPLOY runs `prisma migrate deploy`; health check gates traffic.

## Env and secrets

### GitHub (Actions)

- `DIGITALOCEAN_ACCESS_TOKEN`
- `DIGITALOCEAN_APP_ID`
- `DIGITALOCEAN_REGISTRY` (e.g. `mip`)
- `DPC_APK_DOWNLOAD_URL` (HTTPS URL to the APK asset used for staging)

### App Platform (API service / job)

From `PRODUCTION-DEPLOY.md`, plus staging-specific:

- `DATABASE_URL`, `REDIS_URL`
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `NATIONAL_ID_ENCRYPTION_KEY`
- `PAYMENT_WEBHOOK_SECRET`, `PAYMENT_PROVIDER` (sandbox or stripe test)
- `STRIPE_*` when provider=stripe
- `MERCHANT_WEB_ORIGIN=https://dev.mb-pay.net`
- `DPC_COMPONENT_NAME`
- `DPC_DOWNLOAD_URL=https://dev.mb-pay.net/dpc/app.apk`
- `DPC_PACKAGE_CHECKSUM` (from `scripts/dpc-apk-checksum.sh`)
- `DPC_ENROLLMENT_ENDPOINT=https://api-dev.mb-pay.net/api/v1/devices/enroll/check-in`

### Merchant Web build-time

- `VITE_API_ORIGIN=https://api-dev.mb-pay.net` (already in `apps/merchant-web/.env.production`)

## DNS

| Hostname | Target |
|----------|--------|
| `api-dev.mb-pay.net` | App Platform API component (CNAME as DO instructs) |
| `dev.mb-pay.net` | App Platform web component |

TLS via App Platform-managed certificates after domain verify.

## Health, rollback, errors

- API health path: `GET /api/v1/health/ready` (Postgres).
- Failed deploy: App Platform keeps previous deployment; fix forward with a new green CI+deploy.
- Failed migrate PRE_DEPLOY: deployment aborts; do not route traffic.
- APK rotate: new release URL in GitHub var → redeploy web image → update `DPC_PACKAGE_CHECKSUM` in App env → issue new enrollment QR.

## Out of scope / later prod

- Second app `mip-production` on `main`, domains `mb-pay.net` / `api.mb-pay.net`, manual approval optional.
- SMS OTP vendor, Omise live, iOS MDM.

## Explicit non-claims

- Staging Dockerfile/App live ≠ commercial Device Owner / MDM approval
- Stripe test on staging ≠ Omise production certification
