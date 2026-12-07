# Sales Agent Commission (MDM Credit Packs) — Design

**Date:** 2026-12-07  
**Status:** Approved — implementation plan `docs/superpowers/plans/2026-12-07-sales-agent-commission.md`  
**Decision:** D-099  
**Amends:** D-055 / D-071 / D-092 (no-new-roles) for this **one** platform role only; D-089 (MDM credit packs settle path)  
**Depends on:** `MdmCreditPurchase` SUCCEEDED settle + money ledger (D-089), Merchant Web role-gated shell, JWT auth / refresh

## Goal

ให้คนขาย (`SALES_AGENT`) ได้ส่วนแบ่งจากยอดที่ร้านซื้อแพ็ก MDM credit — ผูกร้านผ่านลิงก์หรือรหัสเชิญ แล้ว **accrue ทันที** ทุกครั้งที่ซื้อสำเร็จ (รวมซื้อซ้ำ) โดย Super Admin ตั้งอัตรา % ต่อคน และ Sale ขอถอนได้ (จ่ายเงินจริงแบบ manual)

## Non-goals (v1)

- โอนเงินอัตโนมัติ (PromptPay / payout API) เข้าบัญชี Sale
- ภาษี / หัก ณ ที่จ่าย ในระบบ
- LINE / email notification ตอนได้ commission หรือมีคำขอถอน
- ส่วนแบ่งจากยอดผ่อนลูกค้า / ค่าธรรมเนียมอื่นที่ไม่ใช่แพ็ก MDM
- Commission จาก `mdmCredits.adjust` (credit ฟรี)
- แอป Sale แยก / Super Admin SPA แยก
- Multi-tier MLM / หลาย Sale ต่อร้านพร้อมกัน
- Sale เห็นข้อมูลลูกค้า / สัญญา / KYC ของร้าน

## Decisions (grill 2026-12-07)

| ID | Decision |
|----|----------|
| SAC-001 | ฐานส่วนแบ่ง = `% × priceThb` ของ `MdmCreditPurchase` ที่ `SUCCEEDED` เท่านั้น |
| SAC-002 | “จ่ายทันที” = **accrue** เข้ายอดค้างของ Sale ตอน webhook settle สำเร็จ — ไม่ใช่โอนธนาคารทันที |
| SAC-003 | Attribution ตลอดชีพต่อร้าน; ย้าย/ถอดผูกได้เฉพาะ `SUPER_ADMIN` |
| SAC-004 | ผูกได้ตอนสมัครร้านใหม่ (`ref`) หรือ OWNER กรอกรหัสทีหลัง; ผูกครั้งเดียวจนกว่า SA จะย้าย |
| SAC-005 | เพิ่ม `PlatformRole.SALES_AGENT` (บัญชีแพลตฟอร์ม `tenantId = null`) |
| SAC-006 | Self-register → `PENDING` → SA approve + ตั้ง % + เปิดรหัส; หรือ SA สร้างให้โดยตรง |
| SAC-007 | อัตรา % ต่อคนเดียว (0.01–50.00); เปลี่ยนแล้วมีผลเฉพาะซื้อครั้งถัดไป |
| SAC-008 | รหัสเชิญเป็นแหล่งความจริง; ลิงก์ = `/register?ref=<CODE>` |
| SAC-009 | Suspend: หยุด accrue + รหัสผูกใหม่ไม่ได้; ยอดเก่าถอนได้; ประวัติไม่ลบ |
| SAC-010 | พอร์ทัล Sale ใน merchant-web: ดูร้าน/ยอด/ประวัติ + แชร์รหัส + **ขอถอน** |
| SAC-011 | ถอน: `PENDING` ล็อกยอด → SA โอนนอกระบบแล้ว mark paid/reject; Sale ยกเลิก PENDING ได้; ทีละ 1; min **100 THB** |
| SAC-012 | บังคับบัญชีธนาคารก่อนถอน; snapshot ธนาคาร/เลข/ชื่อ ตอน request |
| SAC-013 | ไม่สร้าง commission จาก SA credit adjust |
| SAC-014 | รหัสเชิญสร้างตอน approve; Sale เปลี่ยนเองไม่ได้; SA rotate ได้ (รหัสเก่าตายทันที) |
| SAC-015 | Backfill ยอดซื้อเก่าได้: Sale หรือร้านขอ → **SA approve**; ใช้ % ตอน approve; ไม่ double-pay รายการเดิม |
| SAC-016 | รหัส invalid ตอนสมัคร → เตือนแล้วสมัครร้านต่อได้แบบไม่ผูก |
| SAC-017 | เฉพาะ `MERCHANT_OWNER` กรอก/claim รหัสฝั่งร้าน |
| SAC-018 | Sale เห็นเฉพาะ attribution + commission ของตัวเอง |
| SAC-019 | ย้าย A→B: ของเก่าอยู่ A; ซื้อใหม่ไป B; backfill ของ B ได้เฉพาะรายการที่ยังไม่เคย commission |
| SAC-020 | UI ไม่โชว์ UUID — human id `SA000001` + invite code |
| SAC-021 | Audit ครบ: approve/suspend, เปลี่ยน %, ผูก/ย้าย, accrue, ถอน, backfill |
| SAC-022 | Reject สมัครแล้ว re-apply ด้วย email เดิมได้ |
| SAC-023 | ไม่มี tax engine ใน v1 |
| SAC-024 | ปัดเศษ commission = Decimal half-up 2 ทศนิยม |

## Domain model

### Role & identity

- เพิ่ม `SALES_AGENT` ใน `PlatformRole`.
- `User` สำหรับ Sale: `tenantId = null`, `role = SALES_AGENT`, `status` ตาม `UserStatus` เดิม (หรือ map `DISABLED` ≈ ปิด login).
- โปรไฟล์เสริม `SalesAgentProfile` (1:1 กับ `User`):

| Field | Notes |
|-------|--------|
| `agentNumber` | Human id `SA000001` (unique, sequential) |
| `applicationStatus` | `PENDING` \| `APPROVED` \| `REJECTED` |
| `commissionRatePercent` | `DECIMAL(5,2)` nullable จนกว่า SA จะตั้งตอน approve; range 0.01–50.00 |
| `inviteCode` | Plain uppercase unique เมื่อ active (เช่น `SALE-AB12CD`); null ตอน pending/rejected; rotate = ออกโค้ดใหม่ รหัสเก่าใช้ไม่ได้ทันที |
| Bank fields | `bankName`, `bankAccountNumber`, `bankAccountName` (Sale แก้ได้; คำขอถอนใช้ snapshot ตอน request) |
| Timestamps | `approvedAt`, `suspendedAt`, `rejectedAt` + reason optional |

**สถานะใช้งานรหัส:** `APPROVED` + ไม่ suspend + มี `inviteCode` → ใช้ผูกได้  
**Suspend:** ตั้ง `suspendedAt` บน profile; **login ยังได้** เพื่อดูยอด / ขอถอน / ยกเลิก PENDING — ห้ามแค่ accrue ใหม่และใช้รหัสผูกร้าน

### Tenant attribution

`TenantSalesAttribution` (หนึ่งแถว active ต่อ tenant):

| Field | Notes |
|-------|--------|
| `tenantId` | Unique among **active** attributions (หนึ่ง Sale ต่อร้าน) |
| `salesAgentUserId` | FK User |
| `boundAt` | |
| `boundVia` | `REGISTER_REF` \| `OWNER_CLAIM` \| `SA_ASSIGN` |
| `inviteCodeUsed` | Snapshot รหัสตอนผูก |
| `unboundAt` / `unboundReason` | เมื่อ SA ย้าย — soft-close แถวเก่าแล้วเปิดแถวใหม่ |

### Commission ledger

`SalesCommissionEntry` (append-ish; money Decimal):

| Field | Notes |
|-------|--------|
| `salesAgentUserId` | |
| `tenantId` | |
| `sourceType` | `PURCHASE` \| `BACKFILL` |
| `mdmCreditPurchaseId` | Unique ต่อ commission (กัน double-pay / webhook retry) |
| `purchasePriceThb` | Snapshot |
| `ratePercent` | Snapshot ตอน accrue/backfill approve |
| `commissionThb` | `price × rate / 100` half-up 2dp |
| `createdAt` | |

**ยอด available** = sum(commission) − sum(withdrawals locked/paid)  
คำนวณจาก ledger หรือ maintain `SalesAgentWallet` (`availableThb`, `pendingWithdrawThb`) อัปเดตใน transaction เดียวกับ entry — แนะนำ wallet แยกเพื่อกัน race ตอนถอน

### Withdrawals

`SalesWithdrawRequest`:

| Field | Notes |
|-------|--------|
| `requestNumber` | Human id เช่น `SW000001` |
| `salesAgentUserId` | |
| `amountThb` | |
| `status` | `PENDING` \| `PAID` \| `REJECTED` \| `CANCELLED` |
| Bank snapshot | `bankName`, `bankAccountNumber`, `bankAccountName` |
| `saNote` / `paymentRef` | ตอน mark paid |
| `resolvedByUserId`, `resolvedAt` | |

กฎ: อย่างมากหนึ่ง `PENDING` ต่อ Sale; `amount >= 100`; `amount <= available`

### Backfill

`SalesCommissionBackfillRequest`:

| Field | Notes |
|-------|--------|
| `tenantId`, `salesAgentUserId` | ต้องมี attribution active ตรงกัน |
| `requestedByRole` | `SALES_AGENT` \| `MERCHANT_OWNER` \| `SUPER_ADMIN` |
| `status` | `PENDING` \| `APPROVED` \| `REJECTED` |
| On approve | สร้าง `SalesCommissionEntry` ทุก `SUCCEEDED` purchase ของ tenant ที่ยังไม่มี entry; ใช้ rate ปัจจุบันของ Sale |

## Flows

```text
Sale register → PENDING
     ↓ SA approve + rate + invite code
Sale shares link/code
     ↓
Shop register?ref=CODE  OR  OWNER claim code
     ↓ TenantSalesAttribution
Shop buys MDM pack → PromptPay → webhook SUCCEEDED
     ↓ same transaction as credit grant (or immediately after, idempotent by purchaseId)
SalesCommissionEntry + wallet.available += commission
     ↓
Sale request withdraw → PENDING (lock)
     ↓ SA manual transfer
SA mark PAID | REJECT  (or Sale CANCEL)
```

**Accrue hook:** ใน `MdmCreditPurchaseService.trySettleFromWebhook` (หรือ port ข้างๆ) หลัง grant สำเร็จ — ถ้า tenant มี attribution และ Sale ไม่ suspend → สร้าง entry idempotent

**Invalid ref ตอน register:** ไม่ fail ทั้งฟอร์ม; สมัครร้านสำเร็จโดยไม่ผูก + ข้อความเตือน

## Authz

| Permission | Who | Use |
|------------|-----|-----|
| `sales.register` | public (throttled) | สมัครเป็น Sale |
| `sales.me.read` / `sales.me.manage` | `SALES_AGENT` | โปรไฟล์, รหัส/ลิงก์, ledger, ขอถอน, ยกเลิกถอน, ขอ backfill |
| `sales.admin.manage` | `SUPER_ADMIN` | list/approve/reject/suspend, ตั้ง %, rotate code, ย้าย attribution, settle withdraw, approve backfill |
| `sales.attribution.claim` | `MERCHANT_OWNER` | กรอกรหัสผูก (ถ้าร้านยังไม่มี attribution active) |

Sale **ไม่มี** สิทธิ์ tenant APIs อื่น (inventory, contracts, MDM purchase, support session, ฯลฯ)

Login: endpoint เดิม; JWT ใส่ `role=SALES_AGENT`; Merchant Web route gate ไปพอร์ทัล Sale

## API (`/api/v1`) — ร่าง

| Method | Path | Authz | Behavior |
|--------|------|-------|----------|
| `POST` | `/sales/register` | public + throttle | สร้าง User+Profile `PENDING` |
| `GET` | `/sales/me` | Sale | โปรไฟล์, rate, agentNumber, invite, wallet, bank |
| `PATCH` | `/sales/me/bank` | Sale | อัปเดตบัญชีรับเงิน |
| `GET` | `/sales/me/attributions` | Sale | ร้านที่ผูก (ชื่อร้าน/slug — ไม่โชว์ UUID เป็นหลัก) |
| `GET` | `/sales/me/commissions` | Sale | ประวัติ accrue |
| `GET` | `/sales/me/withdrawals` | Sale | ประวัติถอน |
| `POST` | `/sales/me/withdrawals` | Sale | ขอถอน |
| `POST` | `/sales/me/withdrawals/:id/cancel` | Sale | ยกเลิก PENDING |
| `POST` | `/sales/me/backfills` | Sale | ขอ backfill ระบุ tenant ที่ตัวเองผูก |
| `POST` | `/tenants/me/sales-attribution/claim` | OWNER | กรอกรหัสผูก |
| `POST` | `/tenants/me/sales-attribution/backfills` | OWNER | ขอ backfill |
| `GET/POST/PATCH…` | `/admin/sales/...` | SA | คิวสมัคร, approve, suspend, rate, rotate, attributions reassign, withdrawals settle, backfills decide |

ผูกตอน `register-owner`: รับ `ref` / `inviteCode` optional → ถ้า valid ผูกใน transaction สร้าง tenant

Serialize เงินเป็น string 2 ทศนิยมเสมอ

## Merchant Web

- **สาธารณะ:** `/sales/register`; `/register?ref=` ส่งต่อไป `register-owner`
- **Sale shell:** dashboard ยอด available / pending / paid; รายการร้าน; ประวัติ commission; บัญชีธนาคาร; คัดลอกรหัส+ลิงก์; ขอถอน; ขอ backfill
- **OWNER:** ส่วน “รหัสแนะนำ / Sale ที่ผูก” ในตั้งค่าร้าน (claim ครั้งเดียว)
- **SUPER_ADMIN:** หน้า Sales hub — คิวอนุมัติ, จัดการ %, suspend, rotate, ย้ายร้าน, รอถอน, รอ backfill

ไม่โชว์ UUID; ใช้ `SA000001`, ชื่อร้าน, `SALE-XXXX`, `SW000001`

## Security / money

- Decimal เท่านั้น; ไม่ใช้ float
- Commission idempotent ด้วย unique `mdmCreditPurchaseId`
- Withdraw lock ใน DB transaction (กัน double spend)
- Webhook path เดิมต้อง verify signature ก่อน settle/accrue
- Mask / จำกัดโชว์เลขบัญชีใน list (แสดงท้าย 4 หลักได้)
- PDPA: เก็บบัญชีธนาคารเท่าที่จำเป็นสำหรับ payout; audit การเข้าถึงตามแนว pilot
- Rate-limit `sales/register` และ claim code

## Tests (mandatory)

- Accrue ตอน purchase SUCCEEDED; ไม่ accrue ตอน adjust / EXPIRED / CANCELLED
- Webhook retry ไม่ double commission
- Suspend แล้วซื้อใหม่ไม่ accrue; ถอนยอดเก่าได้
- เปลี่ยน % แล้วซื้อใหม่ใช้ % ใหม่; entry เก่ายัง snapshot เดิม
- Bind ครั้งเดียว; claim ซ้ำ → 409; SA reassign ทำงานตาม SAC-019
- Invalid ref ไม่บล็อก register-owner
- Backfill approve สร้างครบรายการที่ขาด; approve ซ้ำไม่ซ้ำเงิน
- Withdraw: min 100, one pending, cancel/reject คืน available, paid ลดยอด
- Authz: Sale แตะ tenant APIs อื่นไม่ได้; STAFF claim ไม่ได้; OWNER/SA paths
- UI ไม่เรนเดอร์ UUID ในพอร์ทัล Sale / SA hub

## Out of scope follow-ups

- Automated bank payout
- Tax invoice / withholding
- Notifications
- Sale performance dashboards / leaderboards
- Custom landing per Sale

## Success criteria

1. Sale สมัคร → SA อนุมัติตั้ง % → ได้รหัส/ลิงก์  
2. ร้านสมัครด้วย ref หรือ OWNER กรอกรหัส → ผูกสำเร็จ  
3. ทุกครั้งที่ซื้อแพ็กสำเร็จ Sale ได้ commission ตาม % ทันทีใน wallet  
4. Sale ขอถอนได้; SA mark paid หลังโอนมือ  
5. Backfill ยอดเก่าได้หลัง SA approve โดยไม่ซ้ำรายการ  
6. การทดสอบ isolation / idempotency / authz ผ่านตามรายการด้านบน

## Open implementation notes (not product questions)

- Human-number allocator แนวเดียวกับ `nextContractNumber`
- จะใส่ accrue ใน transaction เดียวกับ wallet grant หรือ outbox ทันทีหลัง commit — แผน implement เลือกแบบที่ยัง idempotent ภายใต้ retry
- แก้ `docs/product/USER-ROLES.md` ให้ `SALES_AGENT` สอดคล้อง D-099
