# Merchant Installment Plans CRUD — Design

**Date:** 2026-12-07  
**Status:** Approved — implementation plan `docs/superpowers/plans/2026-12-07-merchant-installment-plans-crud.md`  
**Decision:** D-097  
**Supersedes / amends:** D-024 (Plan seed/read-only) for merchant plan management only  
**Depends on:** Existing `InstallmentPlan`, schedule math r1d-v1 (FLAT + REDUCING), Merchant Web OWNER pages, RBAC permissions

## Goal

Let each shop **OWNER** create and manage installment plans: choose **FLAT** or **REDUCING**, set **annual rate**, and set **term months** (free integer), so staff can pick those plans when creating applications.

## Non-goals

- Plan fees / `feesJson` editor
- Hard delete of plans
- Changing schedule math or contract snapshots after activation
- Per-product or per-SKU plan catalogs
- Customer-facing plan picker / public pricing pages
- MANAGER role or STAFF mutate paths
- Tenant-level “allowed months” config table (months live on each plan)

## Decisions (brainstorm)

| ID | Decision |
|----|----------|
| MIP-001 | One plan row = one method + one term + one rate (option A) |
| MIP-002 | Mutate = `MERCHANT_OWNER` only via new `plans.manage` |
| MIP-003 | After any application references a plan: lock `code`, `interestMethod`, `annualRate`, `termMonths`; allow `name` + `active` only |
| MIP-004 | `termMonths` free integer validated **1–36** |
| MIP-005 | No fees in this slice |
| MIP-006 | Dedicated Merchant Web page **แผนผ่อน** (not folded into policy/shop-setup) |
| MIP-007 | No hard delete — deactivate with `active: false` |
| MIP-008 | Keep tenant seed plans (`FLAT-6`, `REDUCING-12`); OWNER may edit/deactivate/add |

## Data model

Reuse existing `InstallmentPlan` (no schema change required for v1):

| Field | Notes |
|-------|--------|
| `code` | Unique per tenant; immutable once plan is referenced by any application |
| `name` | Human label; always editable by OWNER |
| `interestMethod` | `FLAT` \| `REDUCING` |
| `annualRate` | `DECIMAL(18,2)`; no float in API/UI |
| `termMonths` | Integer 1–36 |
| `feesJson` | Leave null / untouched in this slice |
| `active` | Soft enable; application intake lists only `active: true` |

Application / contract continue to **snapshot** `termMonths`, `interestMethod`, `annualRate` at create/submit as today. Deactivating a plan must not mutate existing applications or schedules.

**In-use definition:** any `Application` row with `planId = plan.id` (any status). If none → financial fields editable.

## Authz

| Permission | Who | Use |
|------------|-----|-----|
| `plans.manage` | `MERCHANT_OWNER` only (not STAFF; not required for SUPER_ADMIN support desk unless later allowlisted) | POST/PATCH; GET may return inactive plans |
| (existing JWT tenant member) | OWNER + STAFF | GET active plans for application intake |

Add `plans.manage` to `PERMISSIONS` and include it in OWNER grants; exclude from STAFF.

## API (`/api/v1`)

| Method | Path | Authz | Behavior |
|--------|------|-------|----------|
| `GET` | `/installment-plans` | JWT tenant | Without `plans.manage`: `active: true` only. With `plans.manage`: all plans for tenant (include inactive). |
| `POST` | `/installment-plans` | `plans.manage` | Create plan; default `active: true`; reject duplicate `code` (`409`). |
| `PATCH` | `/installment-plans/:id` | `plans.manage` | Tenant-scoped update. If in-use: only `name`, `active`. Else: also `code`, `interestMethod`, `annualRate`, `termMonths`. |

### Validation

- `interestMethod`: `FLAT` \| `REDUCING`
- `termMonths`: integer `1..36`
- `annualRate`: decimal string/number → `DECIMAL(18,2)`; `>= 0` and `<= 100` for pilot
- `code`, `name`: non-empty trimmed strings; `code` unique per tenant
- Wrong tenant / missing id → `404`
- Forbidden → `403`
- Attempt to change locked financial fields → `409` (message: deactivate and create a new plan)

Serialize `annualRate` as fixed 2-decimal string (existing list serializer pattern). For callers with `plans.manage`, each plan payload also includes `inUse: boolean` (true when any application references the plan) so the Merchant Web edit form can lock financial fields without a separate probe.

## Merchant Web

- New OWNER nav page: **แผนผ่อน** (`plans`), placed with other OWNER settings pages.
- List: name, code, method label (Flat / ลดต้นลดดอก), annual rate, term months, active — **never show UUID**.
- Create form: all create fields.
- Edit form: if in-use, disable financial fields and show short Thai helper text; allow name + active toggle.
- Applications page: keep active-plan picker; show method + months in option label more clearly.

Reuse existing `./ui` primitives and i18n TH/EN keys. No new design system.

## Errors (staff-visible)

| Case | HTTP | Notes |
|------|------|-------|
| Missing `plans.manage` | 403 | |
| Plan not in tenant | 404 | |
| Duplicate code | 409 | |
| Invalid months/rate/method | 400 | |
| Patch locked financial field | 409 | Guide to new plan |

## Tests (mandatory)

- Unit: create; patch unlocked; patch locked rejects financial changes; deactivate
- Authz: STAFF cannot POST/PATCH; OWNER can
- Tenant isolation: cannot read/patch another tenant’s plan
- List: STAFF sees only active; OWNER with manage sees inactive too
- Light path: create FLAT and REDUCING plans → application → schedule still matches existing golden math
- Merchant Web: plans page create + locked-edit UX; OWNER nav includes page

## Out of scope follow-ups

- Fees editor
- Soft-delete / archive UI beyond `active`
- Branch-scoped plans
- Preview amortization table on the plans page (nice-to-have later)

## Success criteria

1. OWNER can add a FLAT plan and a REDUCING plan with chosen months/rates without seed/SQL.
2. STAFF can select only active plans on applications.
3. Changing an in-use plan’s rate/method/months is rejected; existing contracts unchanged.
4. Isolation + financial schedule tests still pass.
