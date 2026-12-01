# Staging deploy (DigitalOcean App Platform)

Staging hosts the Nest API, Merchant Web, and DPC APK download for the Thailand pilot lab. Completing this checklist is **not** a claim that live Device Owner, financing lock, or Omise production are approved.

**Cost-saving now:** manual Droplet + Compose — [MANUAL-STAGING-DEPLOY.md](./MANUAL-STAGING-DEPLOY.md) (**D-086**). Use this App Platform guide when Managed DB + App budget is available (**D-085**).

**Spec / plan:** [design](../superpowers/specs/2026-12-01-digitalocean-staging-cicd-design.md) · [plan](../superpowers/plans/2026-12-01-digitalocean-staging-cicd.md) · **D-085**

## Hosts

| Surface | URL |
|---------|-----|
| Merchant Web | `https://dev.mb-pay.net` |
| API | `https://api-dev.mb-pay.net` |
| DPC APK | `https://dev.mb-pay.net/dpc/app.apk` |
| Health | `https://api-dev.mb-pay.net/api/v1/health/ready` |

## One-time DigitalOcean setup

1. Create a **Container Registry** (documented name: `mip`).
2. Create **Managed PostgreSQL** + **Managed Redis** in `sgp` (or same region as the app).
3. Push bootstrap images once (or let the first green `deploy-staging` run publish `:develop`), then:

```bash
doctl auth init
doctl apps create --spec infrastructure/digitalocean/app-staging.yaml
```

4. In the App settings, add **SECRET** env vars for the `api` service and `migrate` job (at least):

- `DATABASE_URL`, `REDIS_URL`
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` (≥16)
- `NATIONAL_ID_ENCRYPTION_KEY` (≥32)
- `PAYMENT_WEBHOOK_SECRET` (≥32)
- `PAYMENT_PROVIDER` (`sandbox` or `stripe`)
- `STRIPE_PUBLIC_KEY` / `STRIPE_PRIVATE_KEY` when provider is `stripe`
- `DPC_COMPONENT_NAME` (e.g. `com.mip.dpc/com.mip.dpc.MipDeviceAdminReceiver`)
- `DPC_PACKAGE_CHECKSUM` (from `scripts/dpc-apk-checksum.sh` on the hosted APK)

Non-secret defaults already in the spec: `MERCHANT_WEB_ORIGIN`, `DPC_DOWNLOAD_URL`, `DPC_ENROLLMENT_ENDPOINT`.

5. Attach custom domains `dev.mb-pay.net` and `api-dev.mb-pay.net` (create CNAME records as App Platform shows). Wait for managed TLS.

6. Note the App ID for GitHub Secrets.

## GitHub Secrets

| Secret | Purpose |
|--------|---------|
| `DIGITALOCEAN_ACCESS_TOKEN` | doctl + registry login |
| `DIGITALOCEAN_APP_ID` | `doctl apps create-deployment` |
| `DIGITALOCEAN_REGISTRY` | Registry name (e.g. `mip`) |
| `DPC_APK_DOWNLOAD_URL` | HTTPS URL of the APK asset copied to `/dpc/app.apk` |

## CI/CD flow

1. Push or merge to `develop`.
2. Workflow `ci` runs tests.
3. On **successful `push` CI** (not PR-only), `deploy-staging` builds/pushes `mip-api` + `mip-merchant-web` (`:sha` and `:develop`) and triggers App Platform deploy.
4. App Platform `PRE_DEPLOY` job runs `npx prisma migrate deploy` before traffic.

## Stripe webhook (staging)

Point Stripe (test) to:

`https://api-dev.mb-pay.net/api/v1/webhooks/payments/stripe`

Raw body must be preserved for signature verification.

Include PaymentIntent events used by PromptPay **and** `checkout.session.completed` for embedded card Checkout (D-087).

## Rotate DPC APK

1. Publish a new APK (GitHub Release or other HTTPS host).
2. Set `DPC_APK_DOWNLOAD_URL` to that asset; push to `develop` (or re-run deploy).
3. Compute checksum: `scripts/dpc-apk-checksum.sh path/to/app.apk`
4. Update App Platform secret `DPC_PACKAGE_CHECKSUM`.
5. Confirm `GET /api/v1/devices/enrollment/dpc-config-status` and issue a **new** enrollment QR.

See [DPC-HOSTING-CHECKLIST.md](../device-management/DPC-HOSTING-CHECKLIST.md).

## Smoke checks

```bash
curl -fsS https://api-dev.mb-pay.net/api/v1/health/ready
curl -fsSI https://dev.mb-pay.net/
curl -fsSI https://dev.mb-pay.net/dpc/app.apk
```

## Production later

Clone this pattern: new app spec + domains + secrets, track `main`, optional manual approval. Keep the same GHA → DOCR → App Platform shape (D-085).

## Explicit non-claims

- Staging App Platform ≠ commercial Device Owner / MDM approval
- Stripe test on staging ≠ Omise production certification
- Hosting `/dpc/app.apk` ≠ Play / Zero-touch clearance
