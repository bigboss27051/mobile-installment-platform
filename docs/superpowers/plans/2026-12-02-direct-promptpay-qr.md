---
name: Direct PromptPay QR
overview: ให้ร้านตั้งค่า PromptPay มือถือ แล้ว staff สร้าง QR ยอดคงที่เข้าบัญชีร้านโดยตรง จากนั้นยืนยันรับเงินผ่าน collections (ขยายจาก TRANSFER) — ไม่ทำ Stripe ต่อ tenant ในสไลซ์นี้
todos:
  - id: schema-perm
    content: TenantPromptPayConfig + payments.config OWNER-only
    status: completed
  - id: config-api
    content: GET/PUT/DELETE payment-account API + tests
    status: completed
  - id: emv-encoder
    content: PromptPay EMV helper + golden unit tests
    status: completed
  - id: generate-qr
    content: POST contracts/:id/direct-promptpay-qr + gate
    status: completed
  - id: collection-method
    content: PROMPTPAY_QR on recordCollection + ledger
    status: completed
  - id: merchant-ui
    content: Payment settings page + collect UI swap
    status: completed
  - id: docs-d095
    content: DECISION-LOG D-095 + CURRENT-PHASE note
    status: in_progress
isProject: false
---

# Direct PromptPay QR + Staff Confirm

> **For agentic workers:** Use subagent-driven-development or executing-plans. Record **D-095** in [docs/project-management/DECISION-LOG.md](docs/project-management/DECISION-LOG.md). Prefer also saving a copy under `docs/superpowers/plans/2026-12-02-direct-promptpay-qr.md` when executing.

**Goal:** OWNER ตั้งค่า PromptPay มือถือของร้าน; staff สร้าง QR ยอดคงที่บนหน้าสัญญา; หลังลูกค้าโอน staff ยืนยันด้วย `PROMPTPAY_QR` → FIFO / ledger / unlock เหมือนเคาน์เตอร์

**Architecture:** Config ต่อ tenant (คล้าย LINE แต่ไม่มี secret gateway). Generate QR เป็น pure EMV PromptPay payload จากมือถือ + amount (ไม่เรียก Stripe). Settlement ใช้ `recordCollection` ขยาย method — **ไม่** auto-verify จากสแกน QR. MDM packs ยัง platform Stripe ตามเดิม. Merchant collect ซ่อน PromptPay/card gateway rails สำหรับผ่อน

**Tech Stack:** NestJS, Prisma, Jest, Merchant Web React/MUI, PromptPay EMV encoder (lib หรือ pure helper ใน backend)

```mermaid
flowchart LR
  Owner[OWNER_payment_settings] --> Cfg[TenantPromptPayConfig]
  Cfg --> Gen[POST_direct_promptpay_qr]
  Gen --> QR[Fixed_amount_EMV_QR]
  QR --> Pay[Customer_pays_shop]
  Pay --> Conf[POST_collections_PROMPTPAY_QR]
  Conf --> Fifo[FIFO_ledger_unlock]
```

## Concrete choices (locked)

- **Config:** `mobile` (10-digit Thai) + `displayName`; one row per tenant; OWNER via `payments.config` (ไม่ให้ STAFF / ไม่ให้ SA เขียน)
- **Generate:** `POST /api/v1/contracts/:id/direct-promptpay-qr` body `{ amount }` — validate ACTIVE + amount ≤ outstanding + config ready; return `{ payload, amount, displayName, mobileMasked }` — **ไม่เก็บ pending session ใน DB** (YAGNI; confirm ไม่ผูก session)
- **Confirm:** extend `CollectionMethod` with `PROMPTPAY_QR`; ledger debit `PROMPTPAY_DIRECT` (คู่ `INSTALLMENT_RECEIVABLE`); same idempotency / notify / unlock path as TRANSFER
- **UI:** nav **การชำระเงิน** + contract collect: Direct QR + ปุ่มยืนยัน + CASH/TRANSFER; **ลบ/ซ่อน** Stripe PromptPay + Embedded Checkout จาก collect ผ่อน
- **Out of scope:** Omise, Stripe-per-tenant, slip OCR, LINE/Flutter direct QR, national-ID PromptPay, per-branch accounts

## Key files

| Area | Files |
|------|--------|
| Schema | [backend/prisma/schema.prisma](backend/prisma/schema.prisma) — `TenantPromptPayConfig` |
| Authz | [backend/src/common/authz/permissions.ts](backend/src/common/authz/permissions.ts) — `payments.config` OWNER-only |
| Config API | New `payment-account` module mirroring [backend/src/line/line-config.service.ts](backend/src/line/line-config.service.ts) |
| QR encode | New helper e.g. `backend/src/payments/promptpay-qr.ts` + unit golden tests |
| Payments | [payments.service.ts](backend/src/payments/payments.service.ts), [record-collection.dto.ts](backend/src/payments/dto/record-collection.dto.ts), [payments.controller.ts](backend/src/payments/payments.controller.ts) |
| Merchant Web | New settings page; [App.tsx](apps/merchant-web/src/App.tsx) collect panel; [i18n.ts](apps/merchant-web/src/i18n.ts) |
| Docs | DECISION-LOG D-095; brief note in CURRENT-PHASE |

## Implementation tasks

### 1. Schema + permission
- Add `TenantPromptPayConfig` (`tenantId` unique, `mobile`, `displayName`, `status` CONNECTED/DISCONNECTED, timestamps)
- Migration; wire `Tenant` relation
- Add `payments.config` to PERMISSIONS; include in OWNER; **exclude** from STAFF and SUPER_ADMIN write sets (filter like `staff.manage`)

### 2. Config service + API (TDD)
- `GET/PUT/DELETE /api/v1/payment-account` (or `/payments/promptpay-config`)
- Validate mobile `^0[0-9]{9}$`; mask in GET (`08****5678`); DELETE = disconnect
- Tests: OWNER ok, STAFF 403, tenant isolation, validation errors

### 3. PromptPay EMV encoder (TDD)
- Pure function: mobile + amount (Decimal-safe string) → EMVCo payload string
- Golden tests for known amount/mobile; reject amount ≤ 0

### 4. Generate QR endpoint (TDD)
- Staff/OWNER (not customer); require CONNECTED config else `PAYMENT_ACCOUNT_REQUIRED`
- Reuse amount/outstanding checks from `createIntent` / `recordCollection`
- Return payload for frontend QR image lib (existing PromptPay display pattern in App.tsx)

### 5. `PROMPTPAY_QR` collection (TDD)
- Extend DTO `IsIn(['CASH','TRANSFER','PROMPTPAY_QR'])`
- Ledger `PROMPTPAY_DIRECT`; idempotency assertion includes method
- Specs: settle, idempotent replay, authz, over-outstanding

### 6. Merchant Web
- **Payment settings page:** form mobile + displayName, save/disconnect, show ready state (pattern: [line-settings-page.tsx](apps/merchant-web/src/line-settings-page.tsx))
- Nav + OWNER-only entry
- **Contract collect:** replace gateway PromptPay/card rails with: generate Direct QR → show QR → “ยืนยันรับแล้ว” calling collections `PROMPTPAY_QR`; keep CASH/TRANSFER
- i18n TH/EN; error map `PAYMENT_ACCOUNT_REQUIRED`
- Component tests for settings + collect happy path (mock API)

### 7. Docs + regression
- D-095: Direct PromptPay QR + staff confirm; supersedes grilled Stripe-per-tenant for this slice; does not revoke D-069 for MDM/platform sandbox
- Run payments + merchant-web tests; no float money; no UUID in staff-facing copy

## Non-goals / do not touch
- Stripe adapter, MDM purchase webhook, LINE pay session gateway path (leave code; installment Merchant UI simply stops offering those rails)
- D-079 shop setup checklist
