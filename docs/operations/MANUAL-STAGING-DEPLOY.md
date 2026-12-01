# Manual staging deploy (Droplet + Compose)

Cost-saving staging path: one DigitalOcean Droplet runs Postgres, Redis, API, Merchant Web, and Caddy. Completing this checklist is **not** a claim that live Device Owner, financing lock, or Omise production are approved.

**Decision:** D-086 (interim). App Platform + Managed DB (D-085) remains the longer-term path when budget allows — see [STAGING-DEPLOY.md](./STAGING-DEPLOY.md).

## Hosts

| Surface | URL |
|---------|-----|
| Merchant Web | `https://dev.mb-pay.net` |
| API | `https://api-dev.mb-pay.net` |
| DPC APK | `https://dev.mb-pay.net/dpc/app.apk` |
| Health | `https://api-dev.mb-pay.net/api/v1/health/ready` |

## One-time Droplet setup

1. Create a Droplet (Ubuntu 24.04, Singapore, **2 GB RAM** recommended for build+runtime; 1 GB may OOM during image build).
2. Firewall / cloud firewall: allow **22**, **80**, **443** only.
3. Point DNS **A** records:
   - `dev.mb-pay.net` → Droplet IP
   - `api-dev.mb-pay.net` → Droplet IP
4. SSH in and install Docker:

```bash
sudo apt update
sudo apt install -y docker.io docker-compose-v2 git
sudo usermod -aG docker "$USER"   # re-login after
```

5. Clone the repo (or rsync from your laptop):

```bash
git clone <your-repo-url> /opt/mip
cd /opt/mip
git checkout develop
```

6. Env file:

```bash
cp .env.staging.example .env.staging
nano .env.staging   # set POSTGRES_PASSWORD, JWT_*, encryption, DPC checksum, Stripe if needed
```

6b. FCM Admin SDK (required for fast device commands — without it, enqueue stays `QUEUED` until WorkManager ~15m):

```bash
mkdir -p /root/mip-secrets
# From your laptop (file is gitignored):
#   scp mip-dev-*-firebase-adminsdk-*.json root@<droplet>:/root/mip-secrets/firebase-adminsdk.json
chmod 600 /root/mip-secrets/firebase-adminsdk.json
# .env.staging must keep:
#   FCM_HOST_CREDENTIALS_PATH=/root/mip-secrets/firebase-adminsdk.json
#   FCM_SERVICE_ACCOUNT_PATH=/run/secrets/firebase-adminsdk.json
# Do not point FCM_SERVICE_ACCOUNT_PATH at a Mac/Windows laptop path.
```

7. Optional DPC APK before first web build:

```bash
mkdir -p apps/merchant-web/public/dpc
curl -fsSL "$DPC_APK_DOWNLOAD_URL" -o apps/merchant-web/public/dpc/app.apk
# Then: scripts/dpc-apk-checksum.sh apps/merchant-web/public/dpc/app.apk
# Put the result in .env.staging as DPC_PACKAGE_CHECKSUM
```

8. Build and start (Caddy will request Let's Encrypt once DNS is live):

```bash
docker compose --env-file .env.staging -f docker-compose.staging.yml up -d --build
docker compose --env-file .env.staging -f docker-compose.staging.yml --profile migrate run --rm migrate
```

9. Smoke:

```bash
curl -fsS https://api-dev.mb-pay.net/api/v1/health/ready
curl -fsSI https://dev.mb-pay.net/
curl -fsSI https://dev.mb-pay.net/dpc/app.apk
```

10. Stripe test webhook (if using Stripe):

`https://api-dev.mb-pay.net/api/v1/webhooks/payments/stripe`

## Update (manual redeploy)

```bash
cd /opt/mip
git pull
# refresh APK if needed, then:
docker compose --env-file .env.staging -f docker-compose.staging.yml up -d --build
docker compose --env-file .env.staging -f docker-compose.staging.yml --profile migrate run --rm migrate
```

## Seed Super Admin (ops, once per env)

API image includes `scripts/seed-super-admin.cjs` (plain Node — no ts-node / host mount).

```bash
cd /opt/mip   # or /root/mobile-installment-platform
# Rebuild api so the script is in the image if you just pulled this change:
docker compose --env-file .env.staging -f docker-compose.staging.yml up -d --build api

docker compose --env-file .env.staging -f docker-compose.staging.yml exec \
  -e SUPER_ADMIN_EMAIL='ops@example.com' \
  -e SUPER_ADMIN_PASSWORD='at-least-12-chars' \
  -e SUPER_ADMIN_FULL_NAME='Platform Ops' \
  api \
  node /app/scripts/seed-super-admin.cjs
```

Expect `Created SUPER_ADMIN …` or `Updated SUPER_ADMIN …`. Never commit the password.

## Files

| Path | Role |
|------|------|
| `docker-compose.staging.yml` | postgres, redis, api, web, caddy |
| `infrastructure/caddy/Caddyfile` | TLS + reverse proxy |
| `.env.staging.example` | Secret template |
| `backend/Dockerfile` | API image |
| `apps/merchant-web/Dockerfile` | Static nginx + `/dpc/app.apk` |

## Notes

- Postgres/Redis are **not** published on the host; only Caddy listens on 80/443.
- Do not commit `.env.staging`.
- Do not commit `*-firebase-adminsdk-*.json`. Mount via `FCM_HOST_CREDENTIALS_PATH` only.
- Building Merchant Web on a 1 GB Droplet often fails; prefer 2 GB or build images elsewhere and load them on the Droplet.
- This path does not use DO Container Registry or App Platform. Keep D-085 artifacts for a later cutover.

## Explicit non-claims

- Droplet staging ≠ commercial Device Owner / MDM approval
- Stripe test ≠ Omise production certification
- Hosting `/dpc/app.apk` ≠ Play / Zero-touch clearance
