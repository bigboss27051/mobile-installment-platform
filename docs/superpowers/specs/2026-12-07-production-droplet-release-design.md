# Production Droplet Release Design

**Date:** 2026-12-07  
**Status:** Approved — implementation plan `docs/superpowers/plans/2026-12-07-production-droplet-release.md`  
**Parent:** Ops / production readiness (`PRODUCTION-DEPLOY.md`, D-086 staging Droplet pattern)  
**Decision:** D-098  
**Non-claim:** Production host ≠ commercial Device Owner, financing lock, Omise certification, or live SMS delivery

## Goal

Prepare a **production** Droplet + Compose path (mirror of interim staging D-086) with:

- Git branch `release/production` cut from `develop`
- Production compose / Caddy / env templates for fixed hostnames
- Deploy scripts for **API**, **Merchant Web**, and **DPC APK** (selective rebuild)

## Decisions

| ID | Decision |
|----|----------|
| Hosting | Single **Droplet** + Docker Compose (not App Platform in this slice) |
| Staging isolation | **Separate** Droplet / volumes / secrets from `dev.*` staging |
| Branch | Deploy from **`release/production`** (created from `develop`); no forced `main` merge this round |
| Domains | Merchant Web `web-app.mb-pay.net`; API `api.mb-pay.net`; apex `mb-pay.net` for landing + DPC |
| DPC URL | `https://mb-pay.net/dpc/app.apk` (same `web` container as Merchant Web) |
| Pattern | Clone staging files into production-named artifacts (Approach 1) |
| Secrets | `.env.production` on host only; gitignore; example committed |
| APK in git | **No** — download/copy into `apps/merchant-web/public/dpc/app.apk` before web image build |

## Non-Goals

- DigitalOcean App Platform / DOCR / GHA auto-deploy to production
- Managed Postgres/Redis for this slice
- Merging `release/production` → `main` as a gate
- Live SMS vendor, Omise, claiming production Device Owner / financing lock
- Building Android DPC inside deploy scripts (consume published APK URL or local file)
- Committing live secrets, Firebase Admin JSON, or Stripe live keys

## Architecture

```text
DNS A → production Droplet
         │
         ▼
Caddy (Caddyfile.production)
  ├─ web-app.mb-pay.net  → web:80
  ├─ mb-pay.net          → web:80   (/ and /dpc/app.apk)
  └─ api.mb-pay.net      → api:3000
         │
compose: postgres + redis + api + web + caddy
         volumes: mip_production_*
         env: .env.production
         branch: release/production
```

## Components

| Unit | Responsibility |
|------|----------------|
| `release/production` branch | Production pin of `develop` at cut time; Droplet checks out this branch |
| `docker-compose.production.yml` | postgres, redis, migrate profile, api, web, caddy; mounts `Caddyfile.production`; web build-arg `VITE_API_ORIGIN`; `mip_production_*` volumes/network |
| `infrastructure/caddy/Caddyfile.production` | TLS + reverse proxy for three hostnames (`web-app`, `mb-pay.net`, `api`) |
| `.env.production.example` | Secret/config template; real `.env.production` gitignored |
| `apps/merchant-web/Dockerfile` | `ARG VITE_API_ORIGIN` (production compose passes `https://api.mb-pay.net`) |
| `apps/merchant-web/.env.production` | `VITE_API_ORIGIN=https://api.mb-pay.net` for local/docs consistency |
| `scripts/deploy-production-api.sh` | Rebuild/restart `api`; run `migrate` (operator `git pull` separately) |
| `scripts/deploy-production-web.sh` | Rebuild/restart `web` with production API origin build-arg |
| `scripts/deploy-production-apk.sh` | Place APK under `public/dpc/app.apk`; print SHA-256; remind checksum env update; rebuild `web` |
| `scripts/deploy-production-all.sh` | Order: apk (if URL/path given) → api + migrate → web |
| `docs/operations/PRODUCTION-DEPLOY.md` | One-time Droplet/DNS/secrets + script runbook (replace thin checklist) |
| DECISION-LOG **D-098** | Record production Droplet ops decision |

## Required env (production matrix)

| Variable | Production value / notes |
|----------|--------------------------|
| `MERCHANT_WEB_ORIGIN` | `https://web-app.mb-pay.net` |
| `DPC_DOWNLOAD_URL` | `https://mb-pay.net/dpc/app.apk` |
| `DPC_ENROLLMENT_ENDPOINT` | `https://api.mb-pay.net/api/v1/devices/enroll/check-in` |
| `DPC_COMPONENT_NAME` | Same as staging unless shop package changes |
| `DPC_PACKAGE_CHECKSUM` | SHA-256 of hosted APK (update after every APK deploy) |
| `LINE_PAY_LIFF_BASE_URL` | `https://web-app.mb-pay.net/line-pay` |
| `DATABASE_URL` / Postgres | Compose-internal; strong `POSTGRES_PASSWORD` |
| `REDIS_URL` | Compose-internal |
| `JWT_*`, `NATIONAL_ID_ENCRYPTION_KEY`, `PAYMENT_WEBHOOK_SECRET` | Unique production secrets (≥ lengths already enforced) |
| `PAYMENT_PROVIDER` / Stripe | Ops choice; live keys never in git |
| `OTP_CHANNEL` | Default `sandbox` until real SMS adapter |
| `FCM_*` | Host path mount; JSON outside repo |

## Deploy flow

1. Create Droplet (Ubuntu 24.04, ≥2 GB), firewall 22/80/443.
2. DNS A for `web-app.mb-pay.net`, `api.mb-pay.net`, `mb-pay.net` → Droplet IP.
3. Clone repo; `git checkout release/production`.
4. `cp .env.production.example .env.production`; fill secrets; place FCM JSON; set `FCM_HOST_CREDENTIALS_PATH`.
5. Optional: set `DPC_APK_DOWNLOAD_URL` in env or pass to apk script.
6. First boot: `./scripts/deploy-production-all.sh` (or compose `up -d --build` + migrate).
7. Smoke checks (below). Configure Stripe webhook to `https://api.mb-pay.net/api/v1/webhooks/payments/stripe` if using Stripe.
8. Ongoing: pull `release/production`, then run the matching script (`api` / `web` / `apk`).

## Script contracts

All scripts:

- Run from repo root on the Droplet (or `cd` to documented path).
- Use `docker compose --env-file .env.production -f docker-compose.production.yml …`.
- Exit non-zero if `.env.production` missing or critical inputs missing.
- Do not print secret values.

| Script | Actions |
|--------|---------|
| `deploy-production-api.sh` | Build/up `api`; `migrate` profile `run --rm migrate` |
| `deploy-production-web.sh` | Build/up `web` with `VITE_API_ORIGIN=https://api.mb-pay.net` |
| `deploy-production-apk.sh` | Fetch or copy APK → `apps/merchant-web/public/dpc/app.apk`; run `scripts/dpc-apk-checksum.sh`; print checksum + instruct update of `DPC_PACKAGE_CHECKSUM`; rebuild `web` |
| `deploy-production-all.sh` | If APK URL/path given: apk script first; then api+migrate; then web |

## Error handling / safety

- Distinct compose project volumes (`mip_production_*`) so staging data cannot be overwritten by path collision on a mistaken shared host (ops still must use a **separate** Droplet).
- Caddy fails TLS until DNS points correctly — document wait/retry.
- Missing FCM mount: same staging rule (Docker creates a directory if path missing) — document pre-create file.
- After APK rotate: enrollment QR must use updated checksum; old QRs invalid for package verify.
- Never unlock/lock devices from unverified payment webhooks (unchanged product rule).

## Verification (smoke)

```bash
curl -fsS https://api.mb-pay.net/api/v1/health/ready
curl -fsSI https://web-app.mb-pay.net/
curl -fsSI https://mb-pay.net/
curl -fsSI https://mb-pay.net/dpc/app.apk
```

Optional: `GET /api/v1/devices/enrollment/dpc-config-status` after checksum set.

## Git / docs touch list

1. Create and push `release/production` from current `develop`.
2. Add production compose, Caddyfile, env example, deploy scripts.
3. Parameterize Merchant Web Dockerfile `VITE_API_ORIGIN`.
4. Update `apps/merchant-web/.env.production`.
5. Gitignore `.env.production`.
6. Rewrite `PRODUCTION-DEPLOY.md` as Droplet runbook; link from CURRENT-PHASE briefly if needed.
7. Append **D-098** to `DECISION-LOG.md`.

## Explicit non-claims

- Droplet production ≠ commercial Device Owner / MDM / financing approval
- Stripe (if enabled) ≠ Omise production certification
- Hosting `/dpc/app.apk` ≠ Play / Zero-touch clearance
- `OTP_CHANNEL=sms` with BlockedSmsAdapter ≠ real SMS delivery
