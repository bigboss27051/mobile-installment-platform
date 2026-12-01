# LINE LIFF Pay (Pay-session) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a LINE-linked customer type `PAY` / `จ่าย`, open a short-lived LIFF/HTTPS pay page, choose next installment or full outstanding, and create a PromptPay intent through the existing payments path.

**Architecture:** Extend Nest `line` module with hashed `line_pay_sessions`, public `GET/POST` pay-session APIs (no customer JWT), webhook `PAY` handler that replies with `LINE_PAY_LIFF_BASE_URL?session=<rawToken>`, and a public `/line-pay` page in merchant-web. Settlement stays webhook → allocate → unlock → LINE confirmation.

**Tech Stack:** NestJS, Prisma/Postgres, Jest, React (merchant-web), existing `PaymentGatewayPort` / `PaymentsService.createIntent`.

**Spec:** [../specs/2026-12-01-line-liff-pay-design.md](../specs/2026-12-01-line-liff-pay-design.md)

---

## File map

| Path | Responsibility |
|------|----------------|
| `backend/prisma/schema.prisma` + migration | `LinePaySession` model |
| `backend/src/line/line-pay-session.service.ts` | Create/lookup/consume session; amount choice; create intent |
| `backend/src/line/line-pay-session.service.spec.ts` | Unit + isolation + idempotency tests |
| `backend/src/line/line-pay.controller.ts` | Public `GET/POST` under `line/pay-sessions` |
| `backend/src/line/dto/create-line-pay-intent.dto.ts` | `contractId` + `amountChoice` |
| `backend/src/line/line-webhook.service.ts` | `PAY` / `จ่าย` command + HELP text |
| `backend/src/line/line.module.ts` | Wire controller/service; `forwardRef(PaymentsModule)` |
| `backend/src/config/env.validation.ts` + `.env.example` | `LINE_PAY_LIFF_BASE_URL` optional |
| `apps/merchant-web/src/line-pay-page.tsx` (+ spec) | Public pay UI |
| `apps/merchant-web/src/main.tsx` | Route `/line-pay` → pay page (no staff shell) |
| `docs/project-management/DECISION-LOG.md` | D-086 |

---

### Task 1: Prisma `LinePaySession`

**Files:**
- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations/20261201120000_line_pay_sessions/migration.sql`

- [ ] **Step 1: Add model and relations**

In `schema.prisma`, add:

```prisma
model LinePaySession {
  id                  String    @id @default(uuid()) @db.Uuid
  tenantId            String    @map("tenant_id") @db.Uuid
  customerId          String    @map("customer_id") @db.Uuid
  lineUserId          String    @map("line_user_id")
  tokenHash           String    @unique @map("token_hash")
  expiresAt           DateTime  @map("expires_at")
  consumedAt          DateTime? @map("consumed_at")
  preferredContractId String?   @map("preferred_contract_id") @db.Uuid
  createdAt           DateTime  @default(now()) @map("created_at")
  tenant              Tenant    @relation(fields: [tenantId], references: [id])
  customer            Customer  @relation(fields: [customerId], references: [id])

  @@index([tenantId, customerId])
  @@map("line_pay_sessions")
}
```

Add `linePaySessions LinePaySession[]` on `Tenant` and `Customer`.

- [ ] **Step 2: Add migration SQL** matching the model (UUID PKs, FKs, unique `token_hash`).

- [ ] **Step 3: Generate client**

Run: `cd backend && npx prisma generate`  
Expected: success

- [ ] **Step 4: Commit**

```bash
git add backend/prisma/schema.prisma backend/prisma/migrations/20261201120000_line_pay_sessions
git commit -m "$(cat <<'EOF'
feat(line): add line_pay_sessions table for LIFF pay tokens

EOF
)"
```

---

### Task 2: `LinePaySessionService` create + get (TDD)

**Files:**
- Create: `backend/src/line/line-pay-session.service.ts`
- Create: `backend/src/line/line-pay-session.service.spec.ts`
- Modify: `backend/src/line/line.module.ts` (register provider; import `forwardRef(() => PaymentsModule)` and `NotificationsModule` / crypto token if needed — reuse `LINE_CREDENTIALS_CRYPTO` like linking)

- [ ] **Step 1: Write failing tests**

```typescript
describe('LinePaySessionService', () => {
  it('create returns raw token and stores only hash with 15m TTL', async () => {
    // mock prisma.linePaySession.create
    // expect raw token length > 20, create called with tokenHash, expiresAt ~15m
  });

  it('getByRawToken returns 404-style NotFound when unknown', async () => {
    // prisma findUnique null → NotFoundException
  });

  it('getByRawToken returns Gone when expired', async () => {
    // expiresAt in past → GoneException (410)
  });

  it('getByRawToken still returns payload after consumedAt if not expired', async () => {
    // consumedAt set, expiresAt future → success with contracts
  });
});
```

- [ ] **Step 2: Run tests — expect FAIL**

Run: `cd backend && npm test -- line-pay-session.service.spec.ts`  
Expected: FAIL (module/file missing)

- [ ] **Step 3: Implement create + get**

```typescript
const PAY_TTL_MS = 15 * 60 * 1000;

async create(params: {
  tenantId: string;
  customerId: string;
  lineUserId: string;
  preferredContractId?: string | null;
}): Promise<{ rawToken: string; expiresAt: Date; payUrl: string }> {
  const rawToken = randomBytes(24).toString('base64url');
  const tokenHash = this.credentialsCrypto.hashToken(rawToken);
  const expiresAt = new Date(Date.now() + PAY_TTL_MS);
  await this.prisma.linePaySession.create({
    data: {
      tenantId: params.tenantId,
      customerId: params.customerId,
      lineUserId: params.lineUserId,
      tokenHash,
      expiresAt,
      preferredContractId: params.preferredContractId ?? null,
    },
  });
  const base = (process.env.LINE_PAY_LIFF_BASE_URL ?? '').replace(/\/$/, '');
  if (!base) {
    throw new ServiceUnavailableException('LINE_PAY_LIFF_BASE_URL is not configured.');
  }
  return {
    rawToken,
    expiresAt,
    payUrl: `${base}?session=${encodeURIComponent(rawToken)}`,
  };
}

async getSessionView(rawToken: string) {
  const session = await this.findValidSession(rawToken); // NotFound / Gone on expiry
  // Use LineInstallmentQueryService.summarizeForCustomer(tenantId, customerId, preferred contractNumber if set)
  // Map to { merchantName, contracts: [...] } — never put UUID in display fields; contractId allowed for API
  return { data: { ... } };
}
```

Wire `LineInstallmentQueryService` + load tenant name for `merchantName`.

- [ ] **Step 4: Run tests — expect PASS**

- [ ] **Step 5: Commit**

```bash
git add backend/src/line/line-pay-session.service.ts backend/src/line/line-pay-session.service.spec.ts backend/src/line/line.module.ts
git commit -m "$(cat <<'EOF'
feat(line): create and load hashed LIFF pay sessions

EOF
)"
```

---

### Task 3: Create payment intent via session (TDD)

**Files:**
- Modify: `backend/src/line/line-pay-session.service.ts`
- Modify: `backend/src/line/line-pay-session.service.spec.ts`
- Create: `backend/src/line/dto/create-line-pay-intent.dto.ts`

- [ ] **Step 1: Write failing tests**

```typescript
it('amountChoice NEXT uses nextDueAmount from schedule', async () => { /* ... */ });
it('amountChoice OUTSTANDING uses outstandingBalance', async () => { /* ... */ });
it('rejects NEXT when no unpaid installment', async () => { /* Unprocessable */ });
it('consumes session on first successful intent', async () => { /* consumedAt set */ });
it('idempotent replay with same key returns same intent after consume', async () => { /* ... */ });
it('new Idempotency-Key after consume returns 409 Conflict', async () => { /* ... */ });
it('rejects contractId not owned by session customer', async () => { /* NotFound/Forbidden */ });
```

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement `createPaymentIntent`**

```typescript
async createPaymentIntent(params: {
  rawToken: string;
  contractId: string;
  amountChoice: 'NEXT' | 'OUTSTANDING';
  idempotencyKey: string;
}) {
  const session = await this.findValidSession(params.rawToken); // expiry check
  // Build customer TenantContext:
  const ctx: TenantContext = {
    tenantId: session.tenantId,
    userId: `line-pay:${session.id}`,
    role: null,
    audience: 'customer',
    customerId: session.customerId,
  };
  const summary = /* summarize that contract for session.customerId */;
  const amount =
    params.amountChoice === 'NEXT'
      ? summary.nextDueAmount
      : summary.outstandingBalance;
  if (!amount || new Prisma.Decimal(amount).lte(0)) {
    throw new UnprocessableEntityException('Nothing payable for this choice.');
  }

  if (session.consumedAt) {
    // Try resolve existing intent by idempotency key first; else ConflictException
  }

  const intent = await this.payments.createIntent(
    ctx,
    params.contractId,
    amount,
    params.idempotencyKey,
  );

  if (!session.consumedAt) {
    await this.prisma.linePaySession.update({
      where: { id: session.id },
      data: { consumedAt: new Date() },
    });
  }
  return intent;
}
```

DTO:

```typescript
export class CreateLinePayIntentDto {
  @IsUUID()
  contractId!: string;

  @IsIn(['NEXT', 'OUTSTANDING'])
  amountChoice!: 'NEXT' | 'OUTSTANDING';
}
```

- [ ] **Step 4: Run — expect PASS**

- [ ] **Step 5: Commit**

```bash
git add backend/src/line/line-pay-session.service.ts backend/src/line/line-pay-session.service.spec.ts backend/src/line/dto/create-line-pay-intent.dto.ts
git commit -m "$(cat <<'EOF'
feat(line): create PromptPay intents from pay sessions

EOF
)"
```

---

### Task 4: Public controller + env

**Files:**
- Create: `backend/src/line/line-pay.controller.ts`
- Modify: `backend/src/line/line.module.ts` (add controller)
- Modify: `backend/src/config/env.validation.ts`
- Modify: `.env.example`
- Modify: `.env.staging.example` (if present)

- [ ] **Step 1: Controller**

```typescript
@Controller('line/pay-sessions')
export class LinePayController {
  constructor(private readonly paySessions: LinePaySessionService) {}

  @Get(':token')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  async get(@Param('token') token: string) {
    return this.paySessions.getSessionView(token);
  }

  @Post(':token/payment-intents')
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async createIntent(
    @Param('token') token: string,
    @Body() dto: CreateLinePayIntentDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ) {
    if (!idempotencyKey?.trim()) {
      throw new BadRequestException('Idempotency-Key header is required.');
    }
    const intent = await this.paySessions.createPaymentIntent({
      rawToken: token,
      contractId: dto.contractId,
      amountChoice: dto.amountChoice,
      idempotencyKey,
    });
    return { data: intent };
  }
}
```

Confirm global prefix is `api/v1` (existing). No JWT guard.

- [ ] **Step 2: Env**

```typescript
LINE_PAY_LIFF_BASE_URL: Joi.string().uri().optional().allow(''),
```

`.env.example`:

```bash
# Public customer pay page (LIFF or HTTPS). Example: https://dev.mb-pay.net/line-pay
# LINE_PAY_LIFF_BASE_URL=
```

- [ ] **Step 3: Smoke unit/controller test optional — or extend service tests only**

- [ ] **Step 4: Commit**

```bash
git add backend/src/line/line-pay.controller.ts backend/src/line/line.module.ts backend/src/config/env.validation.ts .env.example .env.staging.example
git commit -m "$(cat <<'EOF'
feat(line): expose public pay-session HTTP API

EOF
)"
```

---

### Task 5: Webhook `PAY` / `จ่าย`

**Files:**
- Modify: `backend/src/line/line-webhook.service.ts`
- Modify: `backend/src/line/line-webhook.service.spec.ts`

- [ ] **Step 1: Failing tests**

```typescript
it('PAY when unlinked replies with link hint and does not create session', async () => {});
it('PAY with one contract creates session and reply contains payUrl', async () => {});
it('PAY with multiple contracts asks for PAY C000001', async () => {});
it('PAY C000001 creates session for that contract number', async () => {});
it('HELP lists PAY / จ่าย', async () => {});
```

- [ ] **Step 2: Run — FAIL**

- [ ] **Step 3: Implement in `dispatch` after link check**

Parse:

```typescript
const payMatch = /^(?:PAY|จ่าย)(?:\s+(\S+))?$/i.exec(text);
```

- Unlinked already handled.
- Call `installmentQuery.summarizeForCustomer(tenantId, customerId, payMatch[1])`.
- If multiple and no selection → reply with list (reuse balance formatter) + “ส่ง PAY C000001”.
- If one selected → `paySessions.create(...)` with `preferredContractId: selected.contractId`.
- Reply Thai: `เปิดหน้าจ่ายสัญญา ${contractNumber}:\n${payUrl}` (no UUID).
- If `LINE_PAY_LIFF_BASE_URL` missing → friendly Thai error, do not crash webhook batch.

Update HELP string to include `PAY / จ่าย`.

- [ ] **Step 4: Run — PASS**

- [ ] **Step 5: Commit**

```bash
git add backend/src/line/line-webhook.service.ts backend/src/line/line-webhook.service.spec.ts
git commit -m "$(cat <<'EOF'
feat(line): handle PAY command with LIFF pay-session link

EOF
)"
```

---

### Task 6: Merchant-web `/line-pay` page

**Files:**
- Create: `apps/merchant-web/src/line-pay-page.tsx`
- Create: `apps/merchant-web/src/line-pay-page.spec.tsx`
- Modify: `apps/merchant-web/src/main.tsx`
- Modify: `apps/merchant-web/src/api.ts` only if needed for unauthenticated `fetch` helper (prefer local fetch to `VITE_API_BASE` / relative `/api/v1` — match existing `resolveApiRequestUrl`)

- [ ] **Step 1: Failing UI test**

```typescript
it('shows NEXT and OUTSTANDING choices from GET session', async () => {
  // mock fetch GET → contract C000001 amounts
  // render <LinePayPage sessionToken="tok" />
  // expect buttons with Thai labels / amounts; no UUID text
});

it('POSTs amountChoice and shows PromptPay image when qrPayload has png url', async () => {});
```

- [ ] **Step 2: Implement page**

States: loading → error (expired) → choose amount → pending QR.  
Use `Stack` + `MIP_STACK` / existing `ui` primitives. Copy: “ยังไม่ถือว่าจ่ายจนกว่าผู้ให้บริการยืนยัน”.

- [ ] **Step 3: Bootstrap in `main.tsx`**

```typescript
const params = new URLSearchParams(window.location.search);
const isLinePay = window.location.pathname.replace(/\/$/, '') === '/line-pay';
const session = params.get('session');

ReactDOM.createRoot(...).render(
  <StrictMode>
    <ThemeProvider theme={mipTheme}>
      <CssBaseline />
      {isLinePay ? (
        <LinePayPage sessionToken={session} />
      ) : (
        <I18nProvider><App /></I18nProvider>
      )}
    </ThemeProvider>
  </StrictMode>,
);
```

Ensure nginx/static hosting serves `index.html` for `/line-pay` (check `apps/merchant-web/nginx.conf` — add `try_files` if missing).

- [ ] **Step 4: Run** `cd apps/merchant-web && npm test -- line-pay-page.spec.tsx` — PASS

- [ ] **Step 5: Commit**

```bash
git add apps/merchant-web/src/line-pay-page.tsx apps/merchant-web/src/line-pay-page.spec.tsx apps/merchant-web/src/main.tsx apps/merchant-web/nginx.conf
git commit -m "$(cat <<'EOF'
feat(merchant-web): add public LINE pay page at /line-pay

EOF
)"
```

---

### Task 7: Docs — D-086 + spec status

**Files:**
- Modify: `docs/project-management/DECISION-LOG.md`
- Modify: `docs/superpowers/specs/2026-12-01-line-liff-pay-design.md` (Status → Accepted)
- Modify: `docs/roadmap/CURRENT-PHASE.md` — one line under parallel R3: LIFF pay-session (sandbox)

- [ ] **Step 1: Add D-086**

| D-086 | 2026-12-01 | LINE customer pay via hashed pay-session + LIFF/HTTPS page after ACTIVE link; `amountChoice` NEXT\|OUTSTANDING; no mark-paid from chat; amends D-066 pay non-goal for this path only | Avoid Flutter sideload for pilot pay; reuse PromptPay webhook settlement | Accepted |

- [ ] **Step 2: Commit**

```bash
git add docs/project-management/DECISION-LOG.md docs/superpowers/specs/2026-12-01-line-liff-pay-design.md docs/roadmap/CURRENT-PHASE.md
git commit -m "$(cat <<'EOF'
docs: accept LINE LIFF pay design as D-086

EOF
)"
```

---

### Task 8: Verification gate

- [ ] **Step 1: Backend tests**

Run: `cd backend && npm test -- line-pay-session.service.spec.ts line-webhook.service.spec.ts`  
Expected: PASS

- [ ] **Step 2: Merchant-web tests**

Run: `cd apps/merchant-web && npm test -- line-pay-page.spec.tsx`  
Expected: PASS

- [ ] **Step 3: Manual sandbox checklist** (human)

1. Set `LINE_PAY_LIFF_BASE_URL=http://localhost:5173/line-pay`
2. LINK customer → `PAY` → open URL → choose amount → QR
3. Confirm no UUID on screen; payment confirms only after provider webhook

---

## Spec coverage check

| Spec item | Task |
|-----------|------|
| Pay-session table + hash TTL | 1–2 |
| GET/POST public API | 3–4 |
| NEXT \| OUTSTANDING server-side | 3 |
| Consume + idempotency 409 | 3 |
| Webhook PAY / จ่าย + disambiguation | 5 |
| LIFF/HTTPS page | 6 |
| D-086 / non-claim | 7 |
| Tests isolation / amounts | 2–3, 8 |

## Placeholder scan

None intentional — env may be empty in lab; webhook must handle missing `LINE_PAY_LIFF_BASE_URL` with Thai error (Task 5).
