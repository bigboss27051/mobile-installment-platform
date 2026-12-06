# Production Droplet Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship production Droplet Compose configs, Caddy hosts, env templates, deploy scripts (API / web / APK), and a `release/production` branch cut from `develop` — without claiming Device Owner / financing lock.

**Architecture:** Mirror D-086 staging (`docker-compose.staging.yml` + Caddy + `.env.staging.example`) into production-named artifacts with separate volumes/network and three hostnames (`web-app.mb-pay.net`, `api.mb-pay.net`, `mb-pay.net`). Selective bash deploy scripts rebuild only the requested surface. Merchant Web Dockerfile gains `ARG VITE_API_ORIGIN` so production builds point at `https://api.mb-pay.net`.

**Tech Stack:** Docker Compose, Caddy 2, Nest API Dockerfile, Merchant Web nginx image, bash scripts, DigitalOcean Droplet (ops)

**Spec:** [docs/superpowers/specs/2026-12-07-production-droplet-release-design.md](../specs/2026-12-07-production-droplet-release-design.md)

---

## File map

| Path | Role |
|------|------|
| `docker-compose.production.yml` | Production stack (postgres, redis, migrate, api, web, caddy) |
| `infrastructure/caddy/Caddyfile.production` | TLS + reverse proxy for three hosts |
| `.env.production.example` | Secrets/config template |
| `.gitignore` | Ignore `.env.production` |
| `apps/merchant-web/Dockerfile` | `ARG`/`ENV` `VITE_API_ORIGIN` |
| `apps/merchant-web/.env.production` | `VITE_API_ORIGIN=https://api.mb-pay.net` |
| `scripts/deploy-production-lib.sh` | Shared helpers (repo root, env file, compose wrapper) |
| `scripts/deploy-production-api.sh` | Rebuild api + migrate |
| `scripts/deploy-production-web.sh` | Rebuild web |
| `scripts/deploy-production-apk.sh` | Place APK, checksum, rebuild web |
| `scripts/deploy-production-all.sh` | apk (optional) → api → web |
| `docs/operations/PRODUCTION-DEPLOY.md` | Droplet runbook |
| `docs/project-management/DECISION-LOG.md` | D-098 |
| `docs/roadmap/CURRENT-PHASE.md` | Brief production Droplet note |
| `docs/superpowers/specs/2026-12-07-production-droplet-release-design.md` | Status → plan linked |
| Git branch `release/production` | Cut from `develop` after files land (or include files on branch) |

---

### Task 1: Gitignore + Merchant Web production origin

**Files:**
- Modify: `.gitignore`
- Modify: `apps/merchant-web/.env.production`
- Modify: `apps/merchant-web/Dockerfile`

- [ ] **Step 1: Ignore production env file**

In `.gitignore`, after the `.env.staging` line, add:

```
.env.production
```

- [ ] **Step 2: Point Merchant Web production Vite origin at prod API**

Replace contents of `apps/merchant-web/.env.production` with:

```
# Baked into merchant-web image when VITE_API_ORIGIN is not overridden by Docker ARG.
VITE_API_ORIGIN=https://api.mb-pay.net
```

- [ ] **Step 3: Parameterize Dockerfile build-arg**

Replace the hard-coded `ENV VITE_API_ORIGIN=...` / build section in `apps/merchant-web/Dockerfile` so the build stage uses:

```dockerfile
ARG VITE_API_ORIGIN=https://api-dev.mb-pay.net
ENV VITE_API_ORIGIN=$VITE_API_ORIGIN
RUN pnpm --filter @mip/merchant-web build
```

Keep default as staging so existing staging builds stay correct when no arg is passed. Full build stage around install should remain unchanged except those three lines replacing the previous single `ENV VITE_API_ORIGIN=https://api-dev.mb-pay.net` and `RUN pnpm...` pair.

- [ ] **Step 4: Sanity-check Dockerfile still has one ARG default**

Run: `rg -n "VITE_API_ORIGIN" apps/merchant-web/Dockerfile`

Expected: `ARG` default `api-dev`, `ENV` assignment, and build `RUN` present; no leftover duplicate hard-coded `ENV` without `ARG`.

- [ ] **Step 5: Commit**

```bash
git add .gitignore apps/merchant-web/.env.production apps/merchant-web/Dockerfile
git commit -m "$(cat <<'EOF'
feat(ops): parameterize merchant-web API origin for production builds

EOF
)"
```

---

### Task 2: Caddyfile.production

**Files:**
- Create: `infrastructure/caddy/Caddyfile.production`

- [ ] **Step 1: Create production Caddyfile**

Create `infrastructure/caddy/Caddyfile.production` with exact contents:

```
# Production hosts on a Droplet (manual deploy). Caddy obtains Let's Encrypt certs.
# DNS A records for all three names must point at this Droplet before first start.

web-app.mb-pay.net {
	encode gzip
	reverse_proxy web:80
}

mb-pay.net {
	encode gzip
	reverse_proxy web:80
}

api.mb-pay.net {
	encode gzip
	reverse_proxy api:3000
}
```

- [ ] **Step 2: Confirm three site blocks**

Run: `rg -n "mb-pay.net" infrastructure/caddy/Caddyfile.production`

Expected: `web-app.mb-pay.net`, `mb-pay.net`, `api.mb-pay.net` each once as a site label.

- [ ] **Step 3: Commit**

```bash
git add infrastructure/caddy/Caddyfile.production
git commit -m "$(cat <<'EOF'
feat(ops): add production Caddyfile for web-app, apex, and api hosts

EOF
)"
```

---

### Task 3: docker-compose.production.yml

**Files:**
- Create: `docker-compose.production.yml`
- Reference: `docker-compose.staging.yml`

- [ ] **Step 1: Create production compose file**

Create `docker-compose.production.yml` with exact contents:

```yaml
# Manual production on a single Droplet (D-098). Mirror of staging D-086.
# Usage: see docs/operations/PRODUCTION-DEPLOY.md
#   cp .env.production.example .env.production   # edit secrets
#   ./scripts/deploy-production-all.sh
#   # or:
#   docker compose --env-file .env.production -f docker-compose.production.yml up -d --build
#   docker compose --env-file .env.production -f docker-compose.production.yml --profile migrate run --rm migrate

services:
  postgres:
    image: postgres:16-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: ${POSTGRES_USER:-mip}
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD in .env.production}
      POSTGRES_DB: ${POSTGRES_DB:-mobile_installment}
    volumes:
      - mip_production_pg:/var/lib/postgresql/data
      - ./infrastructure/postgres/init.sql:/docker-entrypoint-initdb.d/init.sql:ro
    healthcheck:
      test:
        [
          "CMD-SHELL",
          "pg_isready -U $$POSTGRES_USER -d $$POSTGRES_DB",
        ]
      interval: 5s
      timeout: 5s
      retries: 10
    networks:
      - mip_production

  redis:
    image: redis:7-alpine
    restart: unless-stopped
    healthcheck:
      test: ["CMD", "redis-cli", "ping"]
      interval: 5s
      timeout: 3s
      retries: 10
    networks:
      - mip_production

  migrate:
    build:
      context: ./backend
      dockerfile: Dockerfile
    command: ["npx", "prisma", "migrate", "deploy"]
    env_file:
      - .env.production
    environment:
      NODE_ENV: production
      DATABASE_URL: postgresql://${POSTGRES_USER:-mip}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB:-mobile_installment}?schema=public
    depends_on:
      postgres:
        condition: service_healthy
    networks:
      - mip_production
    profiles:
      - migrate

  api:
    build:
      context: ./backend
      dockerfile: Dockerfile
    restart: unless-stopped
    env_file:
      - .env.production
    environment:
      NODE_ENV: production
      PORT: "3000"
      DATABASE_URL: postgresql://${POSTGRES_USER:-mip}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB:-mobile_installment}?schema=public
      REDIS_URL: redis://redis:6379
      MERCHANT_WEB_ORIGIN: ${MERCHANT_WEB_ORIGIN:-https://web-app.mb-pay.net}
      FCM_SERVICE_ACCOUNT_PATH: ${FCM_SERVICE_ACCOUNT_PATH:-/run/secrets/firebase-adminsdk.json}
    volumes:
      - mip_production_kyc:/app/storage/kyc
      - ${FCM_HOST_CREDENTIALS_PATH}:/run/secrets/firebase-adminsdk.json:ro
    depends_on:
      postgres:
        condition: service_healthy
      redis:
        condition: service_healthy
    networks:
      - mip_production

  web:
    build:
      context: .
      dockerfile: apps/merchant-web/Dockerfile
      args:
        VITE_API_ORIGIN: ${VITE_API_ORIGIN:-https://api.mb-pay.net}
    restart: unless-stopped
    depends_on:
      - api
    networks:
      - mip_production

  caddy:
    image: caddy:2.8-alpine
    restart: unless-stopped
    ports:
      - "80:80"
      - "443:443"
      - "443:443/udp"
    volumes:
      - ./infrastructure/caddy/Caddyfile.production:/etc/caddy/Caddyfile:ro
      - mip_production_caddy_data:/data
      - mip_production_caddy_config:/config
    depends_on:
      - api
      - web
    networks:
      - mip_production

networks:
  mip_production:
    driver: bridge

volumes:
  mip_production_pg:
  mip_production_kyc:
  mip_production_caddy_data:
  mip_production_caddy_config:
```

- [ ] **Step 2: Validate compose syntax**

Run:

```bash
docker compose -f docker-compose.production.yml config >/dev/null
```

If Docker requires env file for `:?` interpolation, create a throwaway:

```bash
cp .env.staging.example /tmp/mip-prod-compose-check.env
# ensure POSTGRES_PASSWORD is set in that file
docker compose --env-file /tmp/mip-prod-compose-check.env -f docker-compose.production.yml config >/dev/null
rm /tmp/mip-prod-compose-check.env
```

Expected: exit 0, no YAML errors. Confirm output mentions `Caddyfile.production` and `VITE_API_ORIGIN` when dumping config with env file.

- [ ] **Step 3: Commit**

```bash
git add docker-compose.production.yml
git commit -m "$(cat <<'EOF'
feat(ops): add production docker-compose stack with isolated volumes

EOF
)"
```

---

### Task 4: `.env.production.example`

**Files:**
- Create: `.env.production.example`
- Reference: `.env.staging.example`

- [ ] **Step 1: Create production env template**

Create `.env.production.example` with exact contents:

```bash
# Copy to .env.production on the Droplet (never commit).
# docker compose --env-file .env.production -f docker-compose.production.yml ...
# Deploy scripts: ./scripts/deploy-production-{api,web,apk,all}.sh

NODE_ENV=production
PORT=3000

# Postgres (compose service). Use a strong password; URL-safe (avoid @ : / ? #).
POSTGRES_USER=mip
POSTGRES_PASSWORD=change-me-strong-password
POSTGRES_DB=mobile_installment
# Overridden for api/migrate by compose to use host "postgres":
DATABASE_URL=postgresql://mip:change-me-strong-password@postgres:5432/mobile_installment?schema=public
REDIS_URL=redis://redis:6379

NATIONAL_ID_ENCRYPTION_KEY=replace-with-at-least-32-character-secret!!
# Required for API boot (≥32 chars). Missing this → Nest crash loop → Caddy 502.
PAYMENT_WEBHOOK_SECRET=replace-with-at-least-32-character-webhook-secret
PAYMENT_PROVIDER=stripe
STRIPE_WEBHOOK_SECRET=whsec_replace_me
STRIPE_PROMPTPAY_BILLING_EMAIL=contact@example.com
STRIPE_PUBLIC_KEY=pk_live_or_test_replace_me
STRIPE_PRIVATE_KEY=sk_live_or_test_replace_me

JWT_ACCESS_SECRET=replace-access-secret-min-16
JWT_REFRESH_SECRET=replace-refresh-secret-min-16
JWT_ACCESS_TTL=15m
JWT_REFRESH_TTL=7d
CUSTOMER_OTP_SANDBOX_CODE=123456
OTP_CHANNEL=sandbox
OCR_PROVIDER=sandbox
KYC_STORAGE_ROOT=./storage/kyc

MERCHANT_WEB_ORIGIN=https://web-app.mb-pay.net
VITE_API_ORIGIN=https://api.mb-pay.net
# Public LINE pay page (LIFF or HTTPS)
LINE_PAY_LIFF_BASE_URL=https://web-app.mb-pay.net/line-pay
LINE_MESSAGING_PROVIDER=http
DPC_COMPONENT_NAME=com.mip.dpc/com.mip.dpc.MipDeviceAdminReceiver
DPC_DOWNLOAD_URL=https://mb-pay.net/dpc/app.apk
DPC_PACKAGE_CHECKSUM=
DPC_ENROLLMENT_ENDPOINT=https://api.mb-pay.net/api/v1/devices/enroll/check-in

# Optional: used by scripts/deploy-production-apk.sh
# DPC_APK_DOWNLOAD_URL=https://example.com/releases/app.apk

# FCM POLL_NOW. Never commit the JSON. Put it outside the repo on the Droplet.
# Example: scp …-firebase-adminsdk-*.json root@droplet:/root/mip-secrets/firebase-adminsdk.json
FCM_HOST_CREDENTIALS_PATH=/root/mip-secrets/firebase-adminsdk.json
FCM_SERVICE_ACCOUNT_PATH=/run/secrets/firebase-adminsdk.json
```

- [ ] **Step 2: Verify production hostnames (not staging)**

Run: `rg -n "dev\.mb-pay|api-dev|web-app\.mb-pay|api\.mb-pay" .env.production.example`

Expected: matches for `web-app.mb-pay.net`, `api.mb-pay.net`, `mb-pay.net`; **no** `dev.mb-pay.net` or `api-dev.mb-pay.net`.

- [ ] **Step 3: Commit**

```bash
git add .env.production.example
git commit -m "$(cat <<'EOF'
feat(ops): add production env example with mb-pay production hosts

EOF
)"
```

---

### Task 5: Deploy scripts (lib + api + web + apk + all)

**Files:**
- Create: `scripts/deploy-production-lib.sh`
- Create: `scripts/deploy-production-api.sh`
- Create: `scripts/deploy-production-web.sh`
- Create: `scripts/deploy-production-apk.sh`
- Create: `scripts/deploy-production-all.sh`

- [ ] **Step 1: Shared library**

Create `scripts/deploy-production-lib.sh`:

```bash
#!/usr/bin/env bash
# Shared helpers for production Droplet deploy scripts (D-098).
# shellcheck shell=bash

set -euo pipefail

mip_repo_root() {
  local here
  here="$(cd "$(dirname "${BASH_SOURCE[1]}")/.." && pwd)"
  echo "$here"
}

mip_require_prod_env() {
  local root="$1"
  if [[ ! -f "$root/.env.production" ]]; then
    echo "Missing $root/.env.production — copy from .env.production.example" >&2
    exit 1
  fi
}

mip_compose() {
  local root="$1"
  shift
  docker compose --env-file "$root/.env.production" -f "$root/docker-compose.production.yml" "$@"
}
```

- [ ] **Step 2: API deploy script**

Create `scripts/deploy-production-api.sh`:

```bash
#!/usr/bin/env bash
# Rebuild/restart production API and run Prisma migrate deploy.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy-production-lib.sh
source "$SCRIPT_DIR/deploy-production-lib.sh"

ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
mip_require_prod_env "$ROOT"

echo "Building and starting api..."
mip_compose "$ROOT" up -d --build api

echo "Running migrations..."
mip_compose "$ROOT" --profile migrate run --rm migrate

echo "API deploy complete."
```

- [ ] **Step 3: Web deploy script**

Create `scripts/deploy-production-web.sh`:

```bash
#!/usr/bin/env bash
# Rebuild/restart production Merchant Web (VITE_API_ORIGIN from compose/.env).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy-production-lib.sh
source "$SCRIPT_DIR/deploy-production-lib.sh"

ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
mip_require_prod_env "$ROOT"

echo "Building and starting web..."
mip_compose "$ROOT" up -d --build web

echo "Web deploy complete."
```

- [ ] **Step 4: APK deploy script**

Create `scripts/deploy-production-apk.sh`:

```bash
#!/usr/bin/env bash
# Place DPC APK for production web image, print checksum, rebuild web.
# Usage:
#   DPC_APK_DOWNLOAD_URL=https://... ./scripts/deploy-production-apk.sh
#   ./scripts/deploy-production-apk.sh /path/to/app.apk
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=deploy-production-lib.sh
source "$SCRIPT_DIR/deploy-production-lib.sh"

ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
mip_require_prod_env "$ROOT"

DEST_DIR="$ROOT/apps/merchant-web/public/dpc"
DEST_APK="$DEST_DIR/app.apk"
mkdir -p "$DEST_DIR"

SRC_ARG="${1:-}"
if [[ -n "$SRC_ARG" ]]; then
  if [[ ! -f "$SRC_ARG" ]]; then
    echo "APK not found: $SRC_ARG" >&2
    exit 1
  fi
  cp "$SRC_ARG" "$DEST_APK"
elif [[ -n "${DPC_APK_DOWNLOAD_URL:-}" ]]; then
  echo "Downloading APK from DPC_APK_DOWNLOAD_URL..."
  curl -fsSL "$DPC_APK_DOWNLOAD_URL" -o "$DEST_APK"
else
  # Allow URL from .env.production without exporting manually
  # shellcheck disable=SC1091
  set -a
  source "$ROOT/.env.production"
  set +a
  if [[ -z "${DPC_APK_DOWNLOAD_URL:-}" ]]; then
    echo "Provide APK path argument or set DPC_APK_DOWNLOAD_URL" >&2
    exit 1
  fi
  echo "Downloading APK from DPC_APK_DOWNLOAD_URL..."
  curl -fsSL "$DPC_APK_DOWNLOAD_URL" -o "$DEST_APK"
fi

if [[ ! -s "$DEST_APK" ]]; then
  echo "APK missing or empty: $DEST_APK" >&2
  exit 1
fi

CHECKSUM="$("$ROOT/scripts/dpc-apk-checksum.sh" "$DEST_APK")"
echo "DPC_PACKAGE_CHECKSUM=$CHECKSUM"
echo "Update DPC_PACKAGE_CHECKSUM in .env.production, then restart api if checksum changed:"
echo "  docker compose --env-file .env.production -f docker-compose.production.yml up -d api"

echo "Rebuilding web with new APK..."
mip_compose "$ROOT" up -d --build web

echo "APK deploy complete. Hosted at https://mb-pay.net/dpc/app.apk after Caddy is up."
```

- [ ] **Step 5: All wrapper**

Create `scripts/deploy-production-all.sh`:

```bash
#!/usr/bin/env bash
# Full production deploy: optional APK → API+migrate → web.
# APK runs when argument path given or DPC_APK_DOWNLOAD_URL is set in env / .env.production.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

run_apk=0
apk_arg=()
if [[ $# -ge 1 ]]; then
  run_apk=1
  apk_arg=("$1")
else
  if [[ -n "${DPC_APK_DOWNLOAD_URL:-}" ]]; then
    run_apk=1
  elif [[ -f "$ROOT/.env.production" ]] && grep -qE '^DPC_APK_DOWNLOAD_URL=.+' "$ROOT/.env.production"; then
    run_apk=1
  fi
fi

if [[ "$run_apk" -eq 1 ]]; then
  "$SCRIPT_DIR/deploy-production-apk.sh" "${apk_arg[@]+"${apk_arg[@]}"}"
fi

"$SCRIPT_DIR/deploy-production-api.sh"
"$SCRIPT_DIR/deploy-production-web.sh"

echo "Production all-deploy complete."
```

- [ ] **Step 6: Make executable + dry syntax check**

```bash
chmod +x scripts/deploy-production-*.sh
bash -n scripts/deploy-production-lib.sh
bash -n scripts/deploy-production-api.sh
bash -n scripts/deploy-production-web.sh
bash -n scripts/deploy-production-apk.sh
bash -n scripts/deploy-production-all.sh
```

Expected: all exit 0.

- [ ] **Step 7: Verify missing-env failure path**

```bash
cd "$(git rev-parse --show-toplevel)"
# ensure .env.production is absent in workspace
test ! -f .env.production
./scripts/deploy-production-web.sh >/tmp/mip-deploy-web.out 2>/tmp/mip-deploy-web.err || true
rg -n "Missing .*\\.env\\.production" /tmp/mip-deploy-web.err
```

Expected: script exits non-zero; stderr mentions Missing `.env.production`.

- [ ] **Step 8: Commit**

```bash
git add scripts/deploy-production-lib.sh scripts/deploy-production-api.sh \
  scripts/deploy-production-web.sh scripts/deploy-production-apk.sh \
  scripts/deploy-production-all.sh
git commit -m "$(cat <<'EOF'
feat(ops): add production deploy scripts for api, web, and apk

EOF
)"
```

---

### Task 6: PRODUCTION-DEPLOY.md runbook

**Files:**
- Modify: `docs/operations/PRODUCTION-DEPLOY.md` (full rewrite)

- [ ] **Step 1: Replace PRODUCTION-DEPLOY.md**

Write `docs/operations/PRODUCTION-DEPLOY.md` as:

```markdown
# Production deploy (Droplet + Compose)

Manual production path on a single DigitalOcean Droplet (API + Merchant Web + Caddy). Completing this checklist is **not** a claim that live Device Owner, financing lock, Omise production, or live SMS are approved.

**Decision:** D-098. Staging remains Droplet interim (D-086) / App Platform target (D-085). Spec: [2026-12-07-production-droplet-release-design.md](../superpowers/specs/2026-12-07-production-droplet-release-design.md).

**Branch:** check out **`release/production`** on the Droplet (not `develop`).

## Hosts

| Surface | URL |
|---------|-----|
| Merchant Web | `https://web-app.mb-pay.net` |
| Marketing / landing + DPC | `https://mb-pay.net` (APK at `/dpc/app.apk`) |
| API | `https://api.mb-pay.net` |
| Health | `https://api.mb-pay.net/api/v1/health/ready` |

## One-time Droplet setup

1. Create a **separate** Droplet from staging (Ubuntu 24.04, Singapore, **≥2 GB RAM**).
2. Firewall: allow **22**, **80**, **443** only.
3. DNS **A** records → Droplet IP:
   - `web-app.mb-pay.net`
   - `api.mb-pay.net`
   - `mb-pay.net`
4. Install Docker:

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-v2 git curl
sudo usermod -aG docker "$USER"   # re-login after
```

5. Clone and check out release branch:

```bash
git clone <your-repo-url> /opt/mip
cd /opt/mip
git checkout release/production
```

6. Env + FCM:

```bash
cp .env.production.example .env.production
nano .env.production   # unique secrets; production hostnames already set in example

mkdir -p /root/mip-secrets
# scp firebase-adminsdk.json → /root/mip-secrets/firebase-adminsdk.json
chmod 600 /root/mip-secrets/firebase-adminsdk.json
# Keep FCM_HOST_CREDENTIALS_PATH=/root/mip-secrets/firebase-adminsdk.json
```

7. First deploy (APK optional via `DPC_APK_DOWNLOAD_URL` in env or path arg):

```bash
./scripts/deploy-production-all.sh
# or with local APK:
# ./scripts/deploy-production-all.sh /path/to/app.apk
```

8. After APK script prints `DPC_PACKAGE_CHECKSUM=…`, paste into `.env.production` and:

```bash
docker compose --env-file .env.production -f docker-compose.production.yml up -d api
```

9. Smoke:

```bash
curl -fsS https://api.mb-pay.net/api/v1/health/ready
curl -fsSI https://web-app.mb-pay.net/
curl -fsSI https://mb-pay.net/
curl -fsSI https://mb-pay.net/dpc/app.apk
```

10. Stripe webhook (if using Stripe): `https://api.mb-pay.net/api/v1/webhooks/payments/stripe`

## Selective updates

```bash
cd /opt/mip
git pull origin release/production

./scripts/deploy-production-api.sh    # API + migrate
./scripts/deploy-production-web.sh    # Merchant Web image
./scripts/deploy-production-apk.sh    # APK + checksum hint + web rebuild
```

## Seed Super Admin (once)

```bash
docker compose --env-file .env.production -f docker-compose.production.yml exec \
  -e SUPER_ADMIN_EMAIL='ops@example.com' \
  -e SUPER_ADMIN_PASSWORD='at-least-12-chars' \
  -e SUPER_ADMIN_FULL_NAME='Platform Ops' \
  api \
  node /app/scripts/seed-super-admin.cjs
```

Never commit the password.

## Files

| Path | Role |
|------|------|
| `docker-compose.production.yml` | postgres, redis, api, web, caddy |
| `infrastructure/caddy/Caddyfile.production` | TLS + reverse proxy |
| `.env.production.example` | Secret template |
| `scripts/deploy-production-*.sh` | Selective deploy |
| `backend/Dockerfile` | API image |
| `apps/merchant-web/Dockerfile` | Static nginx + `/dpc/app.apk` (`VITE_API_ORIGIN` build-arg) |

## Explicit non-claims

- Droplet production ≠ commercial Device Owner / MDM approval
- Stripe ≠ Omise production certification
- Hosting `/dpc/app.apk` ≠ Play / Zero-touch clearance
- `OTP_CHANNEL=sms` with BlockedSmsAdapter ≠ real SMS delivery
```

- [ ] **Step 2: Commit**

```bash
git add docs/operations/PRODUCTION-DEPLOY.md
git commit -m "$(cat <<'EOF'
docs(ops): rewrite PRODUCTION-DEPLOY as Droplet production runbook

EOF
)"
```

---

### Task 7: Decision log + CURRENT-PHASE + spec status

**Files:**
- Modify: `docs/project-management/DECISION-LOG.md`
- Modify: `docs/roadmap/CURRENT-PHASE.md`
- Modify: `docs/superpowers/specs/2026-12-07-production-droplet-release-design.md`

- [ ] **Step 1: Append D-098**

After the D-095 row in `docs/project-management/DECISION-LOG.md`, insert:

```markdown
| D-098 | 2026-12-07 | **Production host (pilot)** = separate Droplet + `docker-compose.production.yml` + Caddy for `web-app.mb-pay.net`, `api.mb-pay.net`, `mb-pay.net` (DPC at `/dpc/app.apk`). Deploy from branch **`release/production`** via `scripts/deploy-production-{api,web,apk,all}.sh`. Does not revoke D-085 App Platform as longer-term path. Not a Device Owner / financing / Omise claim | Cost-saving mirror of D-086 for prod cutover; selective scripts; fixed public hosts | Accepted (ops) |
```

- [ ] **Step 2: Note in CURRENT-PHASE**

In `docs/roadmap/CURRENT-PHASE.md` under **Production readiness** or **Next**, add one bullet:

```markdown
- **Production Droplet (D-098):** runbook [PRODUCTION-DEPLOY.md](../operations/PRODUCTION-DEPLOY.md); branch `release/production`; hosts `web-app.mb-pay.net` / `api.mb-pay.net` / `mb-pay.net/dpc/app.apk`. Not a Device Owner / financing claim.
```

- [ ] **Step 3: Update spec header status**

In the design spec, set:

```markdown
**Status:** Approved — implementation plan `docs/superpowers/plans/2026-12-07-production-droplet-release.md`
```

- [ ] **Step 4: Commit**

```bash
git add docs/project-management/DECISION-LOG.md docs/roadmap/CURRENT-PHASE.md \
  docs/superpowers/specs/2026-12-07-production-droplet-release-design.md
git commit -m "$(cat <<'EOF'
docs: record D-098 production Droplet decision and plan link

EOF
)"
```

---

### Task 8: Create and push `release/production`

**Files:** none (git only)

- [ ] **Step 1: Ensure working tree clean on develop with prior commits**

```bash
git status
git checkout develop
git pull origin develop
```

Expected: clean tree; Tasks 1–7 commits present on `develop` (or current working branch before cut). If work was done on a feature branch, merge/rebase onto `develop` first per team practice.

- [ ] **Step 2: Cut release branch**

```bash
git checkout -b release/production
git push -u origin release/production
```

Expected: remote branch `origin/release/production` exists.

- [ ] **Step 3: Verify branch tip includes production artifacts**

```bash
git ls-tree -r HEAD --name-only | rg 'docker-compose.production|Caddyfile.production|deploy-production-all|\\.env.production.example'
```

Expected: all four path patterns listed.

- [ ] **Step 4: No extra commit required** unless push needs an empty marker — do **not** create an empty commit.

---

## Self-review (plan vs spec)

| Spec requirement | Task |
|------------------|------|
| `release/production` from develop | Task 8 |
| `docker-compose.production.yml` + `mip_production_*` | Task 3 |
| `Caddyfile.production` three hosts | Task 2 |
| `.env.production.example` + gitignore | Tasks 4 + 1 |
| Dockerfile `VITE_API_ORIGIN` + `.env.production` | Task 1 |
| deploy scripts api/web/apk/all | Task 5 |
| PRODUCTION-DEPLOY runbook | Task 6 |
| D-098 + CURRENT-PHASE | Task 7 |
| Smoke URLs / non-claims | Task 6 |
| No App Platform / no secrets in git | Non-goals honored in Tasks 3–6 |

---
