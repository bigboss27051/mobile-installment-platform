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
