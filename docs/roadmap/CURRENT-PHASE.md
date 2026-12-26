# Current Phase: **Production readiness + direct PromptPay + R3 branch scope** — R2 Android lab COMPLETE

**Previous:** R2 Android lab closeout (D-068) — **COMPLETE**. Stripe PromptPay adapter + OTP SMS port stub + deploy/DPC/legal packets (D-069) on `develop`. Direct shop PromptPay QR collection (D-095) is implemented; deployment still requires applying its migration and configuring each shop.

## Scope (done)

Merchant Web (React) and Customer Android (Flutter) critical paths on real `/api/v1` APIs: staff apply → approve → contract → sandbox PromptPay intent; customer OTP sandbox login, contract/schedule visibility, customer-scoped sandbox intents. Live Omise/Opn remains BLOCKED without credentials.

DM1 session stub + DM2 activate/bind/unbind (database only, no Google/Apple HTTP). Merchant Web **enroll** page creates a session and shows the project DPC QR when the four `DPC_*` settings are present.

## Status

R1 installment core (R1a–R1f) delivered. **R2 Device** is a **Device Provisioning & Enrollment Platform** (see [MASTER-EXECUTION-PLAN.md](../project-management/MASTER-EXECUTION-PLAN.md)).

**Architecture (D-057):** Android **custom DPC + Device Owner + QR** (no PC for normal customer enroll). iOS **Model B + vendor MDM + Configurator iPhone**. Device management **mandatory**. AMAPI is not the lock engine (D-054). Prototype ≠ commercial approval.

**R2 Android lab closeout (2026-11-23, D-068):** Phases **1–4** software + Pad 6 lab evidence are treated as **Android lab COMPLETE**. Full recovery types (`REENROLL` / `REPLACE` / `UNENROLL` / `RELEASE` / `CONTRACT_CLOSE`) + Merchant Web recovery panel shipped. **Do not** claim production Device Owner, financing lock, multi-SKU Zero-touch, or commercial DM5. **Phases 5–6 (iOS)** and **Phase 7 (production validation)** remain open / BLOCKED on Apple + external proof.

### Phase history (Android lab — done)

**Phase 1 software (done):** `NOT_STARTED` / `QR_GENERATED` on sessions; Android QR sets `QR_GENERATED`; `GET /api/v1/devices/:id` returns desired presentation `NONE`, platform state `NONE`, enrollment status, masked IMEI, `outstandingBalance: null` (no lock engine).

**Phase 2 software (QR contract + check-in code, done):** Android QR extras name the project DPC from `DPC_COMPONENT_NAME`, `DPC_DOWNLOAD_URL`, `DPC_PACKAGE_CHECKSUM`, and `DPC_ENROLLMENT_ENDPOINT`. Missing or invalid settings leave the session unissued (`DPC_QR_NOT_CONFIGURED`). `POST /qr` rotates an `enc_` token and stores only the hash while status is `WAITING_FOR_DEVICE` or `QR_GENERATED`. Merchant Web can issue that QR again when the page is not holding a payload. `POST /api/v1/devices/enroll/check-in` accepts that token from a `QR_GENERATED` session and moves it to `ENROLLING` when `deviceOwner` is true. `apps/android-dpc` reads the QR extras and posts that check-in. Lab APK **0.1.2-lab** persists enrollment extras at `GET_PROVISIONING_MODE` / admin-enabled and check-ins from `ADMIN_POLICY_COMPLIANCE` before `RESULT_OK` (20s timeout). **Lab evidence (Xiaomi Pad 6 / pipa, Android 14):** QR Device Owner with **0.1.1-lab** succeeded; device check-in from installed **0.1.2-lab** via `LabProvisioningActivity` moved session `0d2141fb-…` → `ENROLLING` / device `705f8cff-…`. Full QR wipe re-test of auto compliance check-in still optional. **Ask before factory-resetting any phone.** Not production Device Owner / financing approval.

**Phase 3a–3g (lab done):** `device_commands` + policy states; Lock Task; package suspend; reboot HOME recovery; heartbeat; device list; lab HTTPS; soft location when RESTRICT/LOCK (D-061). Pad 6 evidence under `docs/device-management/lab-evidence/`.

**FRP / REENROLL (lab done):** SOP + Merchant FRP checklist (D-060); `REENROLL` recovery API; Welcome QR + LAN HTTPS proven 2026-11-22.

**Phase 4a–4e (lab done):** Payment-to-unlock; overdue evaluate + cron + ladder; merchant policy settings + lock approval queue; WorkManager + FCM poller; Teal/Sand DPC UI. Still lab only.

**Recovery surface (lab done, R2-P4-010):** All five recovery types auto-APPROVED with shared cleanup; Merchant Web **DeviceRecoveryPanel** on device status. No remote wipe from recovery API.

**Parallel track (R3-P0, D-066 + D-088 + D-090 + D-094):** LINE installment comms — tenant OA config, webhook, customer linking, read-only installment replies, payment confirmation / manual reminder templates, **LIFF/HTTPS pay-session** (`PAY` → `/line-pay`), opt-in **`LINE_MESSAGING_PROVIDER=http`** push (staging), and **fixed Rich Menu publish** (default PNG + message actions). Full production LINE consent pack still open.

## Production readiness (2026-11-23)

- **Stripe PromptPay (D-069):** `PAYMENT_PROVIDER=stripe` + `POST /api/v1/webhooks/payments/stripe`. Put keys in env (never git). CI stays sandbox.
- **OTP:** `OTP_CHANNEL=sandbox|sms`; SMS uses `BlockedSmsAdapter` → `SMS_OTP_BLOCKED` until a real vendor adapter exists.
- **Ops:** [PRODUCTION-DEPLOY.md](../operations/PRODUCTION-DEPLOY.md), `backend/Dockerfile`.
- **Production Droplet (D-098):** runbook [PRODUCTION-DEPLOY.md](../operations/PRODUCTION-DEPLOY.md); branch `release/production`; hosts `web-app.mb-pay.net` / `api.mb-pay.net` / `mb-pay.net/dpc/app.apk`. Not a Device Owner / financing claim.
- **DPC / shop software (D-070):** `lab`/`shop` flavors; `GET /api/v1/devices/enrollment/dpc-config-status`; Merchant enroll blocks Android QR until `DPC_*` valid; [SHOP-FLOOR-ANDROID-RUNBOOK.md](../device-management/SHOP-FLOOR-ANDROID-RUNBOOK.md); [DPC-HOSTING-CHECKLIST.md](../device-management/DPC-HOSTING-CHECKLIST.md). **Not** shop-SKU proven / Play-approved.
- **Legal:** [LEGAL-COUNSEL-PACKET.md](../device-management/LEGAL-COUNSEL-PACKET.md) — financing lock still **Unverified**.
- **RBAC / ops hardening (D-071):** STAFF branch assignments + inventory scope; Nest throttler on login/OTP; `GET /api/v1/health/ready`; [OPS-HARDENING-CHECKLIST.md](../security/OPS-HARDENING-CHECKLIST.md) + [PDPA-OFFBOARDING-CHECKLIST.md](../security/PDPA-OFFBOARDING-CHECKLIST.md). **Not** full R3 SaaS / counsel PDPA clearance.
- **Staff / branch management (D-092):** OWNER Merchant Web Staff + Branches pages; `staff.manage` APIs; STAFF-scoped `tenants/me` branches + inventory branch picker. **Not** the full USER-ROLES matrix.
- **Installment collect (D-095 + D-102):** OWNER configures shop PromptPay mobile; staff choose **Stripe PromptPay** (webhook auto-receive + LINE slip fallback, no OCR) or **Direct shop QR** (staff `PROMPTPAY_QR` confirm). Migration: `20261202150000_tenant_promptpay_config` + `20261208180000_payment_intent_expires_slip_proof`. Set `PAYMENT_SLIP_STORAGE_ROOT`; OWNER must re-publish LINE Rich Menu after deploy (six cells incl. สลิป).
- **Branch scope (D-096):** STAFF application/contract visibility and mutations, including staff contract payment APIs, follow the linked IMEI unit’s branch assignment. OWNER/SUPER_ADMIN remain tenant-wide. No schema migration; the branch assignment is derived from existing inventory ownership.
- **Installment plans CRUD (D-097):** OWNER Merchant Web **แผนผ่อน** + `plans.manage` create/patch (FLAT|REDUCING, annual rate, term months 1–36); financial fields lock after any application uses the plan; staff still pick active plans only.
- **Sales agent commission (D-099):** `SALES_AGENT` role + Merchant Web portal/admin; invite attribution on register/claim; accrue `% × priceThb` on MDM pack SUCCEEDED; manual withdraw + SA-approved backfill. Spec/plan under `docs/superpowers/*sales-agent-commission*`.
- **Return-to-stock (D-101):** `POST /contracts/:id/return-to-stock` (`PAYOFF`\|`REPOSSESS`) closes contract, unenrolls device, frees IMEI to `AVAILABLE`; Merchant Web panel on ACTIVE contract detail. `RELEASE` recovery still does not restock. No remote wipe / write-off in this slice. Apply migration `20261208160000_return_to_stock` on deploy.
- **Device HB map + command history:** Merchant Web devices list + status open free Google Maps for last-known soft location (`devices.location.read`); paginated `GET /devices/:id/commands` history with สำเร็จ/ไม่สำเร็จ/รอ under status. Spec/plan under `docs/superpowers/*device-hb-map-command-history*`. Lab/read-only UX — **not** a production Device Owner claim.
- **DPC Remote Config recovery hatches (D-108):** lab `0.1.34-lab` / shop `0.2.6-shop` can turn USB debug and Settings factory reset on/off from Firebase Remote Config. Defaults match D-107. Enable + publish the four boolean keys; install this APK on enrolled units. **Not** a production Device Owner claim.

## Next

- Human: host shop APK + set `DPC_*`; Stripe webhook → public HTTPS (MDM packs); multi-SKU lab (DM0-001); counsel; real SMS vendor.
- Deployment: apply migrations `20261202150000_tenant_promptpay_config` and `20261208180000_payment_intent_expires_slip_proof`; configure each shop's PromptPay account; republish LINE Rich Menu; set `PAYMENT_SLIP_STORAGE_ROOT`.
- Follow-up: full USER-ROLES matrix remains deferred (D-092); Flutter slip upload; slip OCR vendor; Omise.
- **R3** SaaS operations may proceed in parallel. **Prepaid MDM credits (D-089)** still use platform Stripe.
- **Phase 5–6 iOS:** **BLOCKED** on Apple ABM / MDM vendor (D-043).
- **Phase 7:** production validation — not claimed.

**Do not** claim production Device Owner or financing lock. **Skip iOS** until ABM + vendor credentials.

Hardware/Apple **production** proof remains BLOCKED. Google AMAPI inquiry is optional/historical, not the implementation path.

## Out of Scope (still)

Live Omise, refunds as a product feature, production MDM/DPC claims, Stripe-as-PromptPay-primary, Super Admin / Merchant Mobile / DPC scaffolding in one change, requiring Play Protect disable, putting secrets in QR codes, AMAPI overdue lock.
