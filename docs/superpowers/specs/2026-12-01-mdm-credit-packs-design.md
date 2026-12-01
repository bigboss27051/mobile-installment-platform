# MDM Credit Packs (Prepaid SaaS) — Design

**Status:** Approved (grill 2026-12-01)  
**Plan:** [../plans/2026-12-01-mdm-credit-packs.md](../plans/2026-12-01-mdm-credit-packs.md)  
**Decision:** D-088

## Problem

Merchants enroll MDM-managed devices with no prepaid seat metering. Platform needs a Thailand-pilot SaaS fee: **1 credit = 1 device bound to a contract**, sold as credit packs with volume bonus.

## Non-goals (v1)

- Monthly subscription / SA-04 `SubscriptionPlan` entitlements
- Self-serve refunds, VAT tax invoices, LINE low-balance notify
- Cross-tenant credit transfer
- Retroactive debit of devices already bound before launch
- Separate Super Admin SPA (use API + Merchant Web role-gated pages)

## Model

| Concept | Rule |
|---------|------|
| Unit | 1 credit ↔ 1 successful **new** device↔contract bind (Android + iOS share one tenant pool) |
| Wallet | Per **tenant**: `availableCredits`, `reservedCredits` |
| Buyers | `MERCHANT_OWNER` only; staff see balance / hit enroll gate |
| Packs | DB catalog; seed from base×270 THB + bonus % as **extra credits** |
| Consume | **Reserve** on enrollment create → **Commit** on bind success → **Release** on cancel/expire/fail |
| Device swap | New IMEI on same contract = new credit; same IMEI rebind = no charge |
| Empty wallet | Hard-gate enrollment create (and activate/bind if no reservation) |
| Expiry | Credits do not expire by time |
| Starter | New tenants start at **0** |
| Refunds | No merchant self-serve; Super Admin manual adjust + reason |
| Grandfather | Existing binds before feature flag/deploy are not debited |

### Seed catalog (bonus = extra credits; price = base × 270)

| Base | Bonus % | Total credits | Price THB |
|------|---------|---------------|-----------|
| 30 | 0 | 30 | 8,100 |
| 50 | 2 | 51 | 13,500 |
| 80 | 5 | 84 | 21,600 |
| 100 | 12 | 112 | 27,000 |
| 300 | 13 | 339 | 81,000 |
| 500 | 14 | 570 | 135,000 |
| 700 | 15 | 805 | 189,000 |
| 1000 | 16 | 1160 | 270,000 |

Catalog row stores `baseCredits`, `bonusPercent`, `totalCredits`, `priceThb` (editable). Formula ×270 is seed/default only.

## Payment

- PromptPay via existing `PaymentGatewayPort` (sandbox/Stripe).
- **Do not** allocate installment schedule / unlock devices from these payments.
- One **pending** credit purchase per tenant; one pack per order; snapshot pack fields on the order at intent create.
- TTL default **30 minutes**; expire without grant; webhook idempotent by provider event / purchase id.
- Money + credit grant only after verified webhook success.
- THB money audit: post `LedgerDomain.SAAS` paired entries **or** equivalent purchase-linked SAAS journal — never `allocateFifo`. Clarifies MODULE-DEPENDENCIES rule 4 as no shared **installment allocation semantics** (domain discriminant / separate purchase table OK).

## Surfaces

- Merchant Web: balance (available/reserved), pack buy + QR, history (human ids only — D-074), banner when available ≤ 5.
- Super Admin (role-gated): catalog CRUD-ish (create/update/activate), per-tenant adjust + history.
- Enrollment/bind services call wallet port; error code e.g. `MDM_CREDITS_REQUIRED`.

## Security / tenancy

- Tenant isolation on wallet, purchases, txns.
- Manual adjust: Super Admin only + non-empty reason + audit txn.
- RBAC: `mdmCredits.purchase` (owner), `mdmCredits.read` (owner+staff), `mdmCredits.catalog.manage` / `mdmCredits.adjust` (super admin).
- No secrets in QR; reuse webhook signature verification.

## Testing (mandatory)

- Tenant isolation on wallet/purchase/adjust
- Purchase webhook idempotency (no double grant)
- Reserve/commit/release + concurrent last-credit race
- Enrollment blocked at 0; grandfather path
- Device swap debits; same-IMEI rebind does not
- Pending-one + snapshot price stability when catalog changes
