# DigitalOcean Staging CI/CD Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add App Platform staging spec, merchant-web nginx image, GitHub deploy workflow gated on CI success for `develop`, and a staging ops runbook for `dev.mb-pay.net` / `api-dev.mb-pay.net` including `/dpc/app.apk`.

**Architecture:** GitHub Actions `ci` stays the test gate. A new `deploy-staging` workflow listens for successful `ci` on `develop`, pushes API + merchant-web images to DOCR, then triggers App Platform deployment. PRE_DEPLOY runs Prisma migrate; custom domains terminate TLS on App Platform.

**Tech Stack:** GitHub Actions, doctl, DigitalOcean Container Registry + App Platform, Docker multi-stage (Nest API existing + nginx merchant-web), Managed Postgres/Redis.

**Spec:** `docs/superpowers/specs/2026-12-01-digitalocean-staging-cicd-design.md`

---

## File map

| Path | Role |
|------|------|
| `apps/merchant-web/Dockerfile` | Build Vite app + serve with nginx; optional APK at `/dpc/app.apk` |
| `apps/merchant-web/nginx.conf` | SPA fallback + long-cache APK path |
| `apps/merchant-web/public/dpc/.gitkeep` | Ensure `/dpc/` exists; APK not committed |
| `infrastructure/digitalocean/app-staging.yaml` | App Platform spec template |
| `.github/workflows/deploy-staging.yml` | Post-CI deploy to staging |
| `docs/operations/STAGING-DEPLOY.md` | One-time setup + rotate DPC |
| `docs/operations/PRODUCTION-DEPLOY.md` | Link to staging doc |
| `docs/project-management/DECISION-LOG.md` | Record D-085 hosting/CI decision |

---

### Task 1: Merchant Web nginx image

**Files:**
- Create: `apps/merchant-web/nginx.conf`
- Create: `apps/merchant-web/Dockerfile`
- Create: `apps/merchant-web/public/dpc/.gitkeep`

- [ ] **Step 1: Add nginx config**

```nginx
server {
  listen 80;
  server_name _;
  root /usr/share/nginx/html;
  index index.html;

  location /dpc/ {
    default_type application/vnd.android.package-archive;
    add_header Cache-Control "public, max-age=300";
    try_files $uri =404;
  }

  location / {
    try_files $uri $uri/ /index.html;
  }
}
```

- [ ] **Step 2: Add Dockerfile** (context = repo root when built from CI; document `apps/merchant-web` context alternative)

Build from **repository root** so pnpm workspace resolves:

```dockerfile
# Build from repo root. See apps/merchant-web/Dockerfile (verified locally).
# Copies workspace package.json files for frozen lockfile, installs
# @mip/merchant-web..., then Vite build with VITE_API_ORIGIN=https://api-dev.mb-pay.net.
# Runner: nginx:1.27-alpine + nginx.conf; APK may be present under public/dpc/app.apk.
```

- [ ] **Step 3: Add `public/dpc/.gitkeep`**

- [ ] **Step 4: Sanity-check Dockerfile paths against real lockfile/workspace files at repo root**

Run: `ls package.json pnpm-workspace.yaml pnpm-lock.yaml apps/merchant-web/package.json`  
Expected: all exist

- [ ] **Step 5: Commit** (only if user requested commits)

---

### Task 2: App Platform staging spec

**Files:**
- Create: `infrastructure/digitalocean/app-staging.yaml`

- [ ] **Step 1: Write spec** with placeholders `REGISTRY` replaced by operator at create time (use `mip` as documented default):

```yaml
name: mip-staging
region: sgp
features:
  - buildpack-stack=ubuntu-22
services:
  - name: api
    http_port: 3000
    instance_count: 1
    instance_size_slug: basic-xxs
    image:
      registry_type: DOCR
      registry: mip
      repository: mip-api
      tag: develop
    health_check:
      http_path: /api/v1/health/ready
      initial_delay_seconds: 20
      period_seconds: 10
      timeout_seconds: 5
      success_threshold: 1
      failure_threshold: 3
    envs:
      - key: NODE_ENV
        value: production
      - key: PORT
        value: "3000"
      - key: MERCHANT_WEB_ORIGIN
        value: https://dev.mb-pay.net
      - key: DPC_DOWNLOAD_URL
        value: https://dev.mb-pay.net/dpc/app.apk
      - key: DPC_ENROLLMENT_ENDPOINT
        value: https://api-dev.mb-pay.net/api/v1/devices/enroll/check-in
      # DATABASE_URL, REDIS_URL, secrets: set in DO UI / doctl as SECRET type
    domains:
      - domain: api-dev.mb-pay.net
        type: PRIMARY
  - name: web
    http_port: 80
    instance_count: 1
    instance_size_slug: basic-xxs
    image:
      registry_type: DOCR
      registry: mip
      repository: mip-merchant-web
      tag: develop
    routes:
      - path: /
    domains:
      - domain: dev.mb-pay.net
        type: PRIMARY
jobs:
  - name: migrate
    kind: PRE_DEPLOY
    image:
      registry_type: DOCR
      registry: mip
      repository: mip-api
      tag: develop
    run_command: npx prisma migrate deploy
    envs:
      - key: NODE_ENV
        value: production
      # DATABASE_URL must be bound as SECRET (same as api)
```

Note: After first `doctl apps create --spec ...`, bind Managed DB/Redis and secret envs in console. Image registry name must match `DIGITALOCEAN_REGISTRY`.

- [ ] **Step 2: Commit** (if requested)

---

### Task 3: Deploy workflow

**Files:**
- Create: `.github/workflows/deploy-staging.yml`
- Verify: `.github/workflows/ci.yml` has `name: ci`

- [ ] **Step 1: Confirm CI workflow name is exactly `ci`**

- [ ] **Step 2: Add deploy-staging.yml**

```yaml
name: deploy-staging

on:
  workflow_run:
    workflows: ["ci"]
    types: [completed]
    branches: [develop]

permissions:
  contents: read
  packages: read

jobs:
  deploy:
    if: ${{ github.event.workflow_run.conclusion == 'success' && github.event.workflow_run.event == 'push' }}
    runs-on: ubuntu-latest
    steps:
      - name: Checkout develop SHA from CI run
        uses: actions/checkout@v4
        with:
          ref: ${{ github.event.workflow_run.head_sha }}

      - name: Install doctl
        uses: digitalocean/action-doctl@v2
        with:
          token: ${{ secrets.DIGITALOCEAN_ACCESS_TOKEN }}

      - name: Login to DOCR
        run: doctl registry login

      - name: Set image tags
        id: meta
        run: |
          SHA="${{ github.event.workflow_run.head_sha }}"
          SHORT="${SHA:0:7}"
          REG="${{ secrets.DIGITALOCEAN_REGISTRY }}"
          echo "sha=$SHA" >> "$GITHUB_OUTPUT"
          echo "api=registry.digitalocean.com/${REG}/mip-api:${SHORT}" >> "$GITHUB_OUTPUT"
          echo "api_develop=registry.digitalocean.com/${REG}/mip-api:develop" >> "$GITHUB_OUTPUT"
          echo "web=registry.digitalocean.com/${REG}/mip-merchant-web:${SHORT}" >> "$GITHUB_OUTPUT"
          echo "web_develop=registry.digitalocean.com/${REG}/mip-merchant-web:develop" >> "$GITHUB_OUTPUT"

      - name: Build and push API image
        working-directory: backend
        run: |
          docker build -t "${{ steps.meta.outputs.api }}" -t "${{ steps.meta.outputs.api_develop }}" .
          docker push "${{ steps.meta.outputs.api }}"
          docker push "${{ steps.meta.outputs.api_develop }}"

      - name: Fetch DPC APK into public/dpc
        env:
          DPC_APK_DOWNLOAD_URL: ${{ secrets.DPC_APK_DOWNLOAD_URL }}
        run: |
          mkdir -p apps/merchant-web/public/dpc
          if [ -z "$DPC_APK_DOWNLOAD_URL" ]; then
            echo "DPC_APK_DOWNLOAD_URL secret is required" >&2
            exit 1
          fi
          curl -fsSL "$DPC_APK_DOWNLOAD_URL" -o apps/merchant-web/public/dpc/app.apk
          test -s apps/merchant-web/public/dpc/app.apk

      - name: Build and push Merchant Web image
        run: |
          docker build -f apps/merchant-web/Dockerfile \
            -t "${{ steps.meta.outputs.web }}" \
            -t "${{ steps.meta.outputs.web_develop }}" .
          docker push "${{ steps.meta.outputs.web }}"
          docker push "${{ steps.meta.outputs.web_develop }}"

      - name: Trigger App Platform deployment
        run: doctl apps create-deployment "${{ secrets.DIGITALOCEAN_APP_ID }}" --force-rebuild --wait=false
```

- [ ] **Step 3: Commit** (if requested)

---

### Task 4: Ops docs + decision log

**Files:**
- Create: `docs/operations/STAGING-DEPLOY.md`
- Modify: `docs/operations/PRODUCTION-DEPLOY.md` (add link at top)
- Modify: `docs/project-management/DECISION-LOG.md` (D-085)

- [ ] **Step 1: Write STAGING-DEPLOY.md** covering: create registry + app from spec, set secrets, DNS for both hosts, GitHub secrets list, Stripe webhook URL, DPC checksum rotate with `scripts/dpc-apk-checksum.sh`, smoke checks (`/api/v1/health/ready`, `/dpc/app.apk`), non-claims.

- [ ] **Step 2: Link from PRODUCTION-DEPLOY.md**

- [ ] **Step 3: Add D-085** — App Platform staging via GHA+DOCR; domains; DPC under merchant web path.

- [ ] **Step 4: Commit** (if requested)

---

### Task 5: Local verification (no live DO required)

- [ ] **Step 1: Validate workflow YAML parses** — ensure `ci` workflow `name:` is `ci`.
- [ ] **Step 2: Dry-run merchant-web Dockerfile build if Docker available** (optional; skip if no daemon).
- [ ] **Step 3: Confirm `.gitignore` does not ignore `public/dpc/.gitkeep` but would ignore `*.apk` if added — add `apps/merchant-web/public/dpc/*.apk` to `.gitignore` if missing.

---

## Self-review vs spec

| Spec requirement | Task |
|------------------|------|
| GHA gate after CI on develop | Task 3 `workflow_run` |
| API + web images on App Platform | Tasks 1–2 |
| Domains api-dev / dev | Task 2 + 4 |
| DPC at `/dpc/app.apk` | Tasks 1, 3, 4 |
| migrate PRE_DEPLOY | Task 2 |
| No APK in git | Task 1 gitkeep + Task 5 gitignore |
| Staging runbook | Task 4 |
| Prod later same method | Documented in STAGING-DEPLOY.md |

---

## Execution note

Creating the DigitalOcean App, Managed DB/Redis, DNS, and GitHub secrets is **operator-side** (human). This plan delivers repo artifacts only; live deploy stays BLOCKED until those exist.
