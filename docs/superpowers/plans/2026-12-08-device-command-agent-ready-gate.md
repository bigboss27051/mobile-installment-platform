# Device Command Agent-Ready Gate Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reject Android command enqueue when the device has no agent session or is not `ENROLLED`/`ACTIVE`, and disable Merchant Web command UI with a clear re-enroll message.

**Architecture:** Gate in `DeviceCommandsService.enqueue` using `agentTokenHash` + lifecycle status. Expose boolean `agentReady` on `getDashboard` (never the token). Merchant `DeviceCommandPanel` takes `agentReady` from `DeviceStatusPanel` and disables the form when false; map API conflict `DEVICE_AGENT_NOT_READY` to the same copy.

**Tech Stack:** NestJS + Prisma + Jest; React + Vitest + existing i18n/`ApiError`.

**Spec:** `docs/superpowers/specs/2026-12-08-device-command-agent-ready-gate-design.md`

---

## File map

| File | Responsibility |
|------|----------------|
| `backend/src/devices/device-commands.service.ts` | Enforce agent-ready before create |
| `backend/src/devices/device-commands.service.spec.ts` | Enqueue reject/allow cases |
| `backend/src/devices/device-lifecycle.service.ts` | Add `agentReady` on dashboard |
| `backend/src/devices/device-lifecycle.service.spec.ts` | Assert `agentReady` |
| `apps/merchant-web/src/device-status-panel.tsx` | Type + pass `agentReady` |
| `apps/merchant-web/src/device-command-panel.tsx` | Disable UI + error map |
| `apps/merchant-web/src/device-command-panel.spec.tsx` | Disabled / ready tests |
| `apps/merchant-web/src/device-status-panel.spec.tsx` | Dashboard fixture includes `agentReady` if asserted |
| `apps/merchant-web/src/i18n.ts` | TH/EN `deviceCommand.agentNotReady` |

---

### Task 1: Backend enqueue gate (TDD)

**Files:**
- Modify: `backend/src/devices/device-commands.service.spec.ts`
- Modify: `backend/src/devices/device-commands.service.ts`

- [ ] **Step 1: Write failing tests**

Add after the existing “rejects enqueue without a reason” test. Import `DeviceLifecycleStatus` from `@prisma/client`.

```typescript
  it('rejects enqueue when device is UNENROLLED', async () => {
    prisma.device.findFirst.mockResolvedValue({
      id: 'dev-1',
      tenantId: 'tenant-a',
      platform: 'ANDROID',
      status: DeviceLifecycleStatus.UNENROLLED,
      agentTokenHash: 'hash-stale',
      fcmToken: null,
    });
    await expect(
      service.enqueue(user, 'dev-1', {
        type: DeviceCommandType.START_LOCK_TASK,
        reason: 'lab',
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ message: 'DEVICE_AGENT_NOT_READY' }),
    });
    expect(prisma.deviceCommand.create).not.toHaveBeenCalled();
  });

  it('rejects enqueue when agentTokenHash is missing', async () => {
    prisma.device.findFirst.mockResolvedValue({
      id: 'dev-1',
      tenantId: 'tenant-a',
      platform: 'ANDROID',
      status: DeviceLifecycleStatus.ACTIVE,
      agentTokenHash: null,
      fcmToken: null,
    });
    await expect(
      service.enqueue(user, 'dev-1', {
        type: DeviceCommandType.STOP_PACKAGE_SUSPEND,
        reason: 'test',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(
      service.enqueue(user, 'dev-1', {
        type: DeviceCommandType.STOP_PACKAGE_SUSPEND,
        reason: 'test',
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ message: 'DEVICE_AGENT_NOT_READY' }),
    });
  });

  it('rejects enqueue when status is PENDING_ENROLL', async () => {
    prisma.device.findFirst.mockResolvedValue({
      id: 'dev-1',
      tenantId: 'tenant-a',
      platform: 'ANDROID',
      status: DeviceLifecycleStatus.PENDING_ENROLL,
      agentTokenHash: null,
      fcmToken: null,
    });
    await expect(
      service.enqueue(user, 'dev-1', {
        type: DeviceCommandType.START_PACKAGE_SUSPEND,
        reason: 'lab',
      }),
    ).rejects.toMatchObject({
      response: expect.objectContaining({ message: 'DEVICE_AGENT_NOT_READY' }),
    });
  });
```

Update existing happy-path enqueue mocks to include:

```typescript
status: DeviceLifecycleStatus.ACTIVE,
agentTokenHash: 'hash-ok',
```

(on every `prisma.device.findFirst.mockResolvedValue` used for successful enqueue / FCM tests).

- [ ] **Step 2: Run tests — expect FAIL**

```bash
cd backend && pnpm exec jest src/devices/device-commands.service.spec.ts --no-cache 2>&1 | tail -40
```

Expected: new tests fail (enqueue still succeeds / no `DEVICE_AGENT_NOT_READY`).

- [ ] **Step 3: Implement gate**

In `enqueue`, after the platform check:

```typescript
    const agentHash = device.agentTokenHash?.trim();
    const statusReady =
      device.status === DeviceLifecycleStatus.ENROLLED ||
      device.status === DeviceLifecycleStatus.ACTIVE;
    if (!agentHash || !statusReady) {
      throw new ConflictException('DEVICE_AGENT_NOT_READY');
    }
```

Import `DeviceLifecycleStatus` from `@prisma/client`.

- [ ] **Step 4: Run tests — expect PASS**

```bash
cd backend && pnpm exec jest src/devices/device-commands.service.spec.ts --no-cache 2>&1 | tail -30
```

- [ ] **Step 5: Commit** (only if user asked to commit)

---

### Task 2: Dashboard `agentReady` (TDD)

**Files:**
- Modify: `backend/src/devices/device-lifecycle.service.spec.ts`
- Modify: `backend/src/devices/device-lifecycle.service.ts`

- [ ] **Step 1: Extend dashboard test**

In `returns dashboard fields and 404 for another tenant`, add `agentTokenHash: 'hashed'` to the mock device and expect:

```typescript
agentReady: true,
```

Add a new test:

```typescript
  it('sets agentReady false when UNENROLLED or token missing', async () => {
    prisma.device.findFirst.mockResolvedValueOnce({
      id: 'd1',
      platform: 'ANDROID',
      status: DeviceLifecycleStatus.UNENROLLED,
      agentTokenHash: null,
      lastHeartbeatAt: null,
      lastLocationLat: null,
      lastLocationLng: null,
      lastLocationAccuracyM: null,
      lastLocationSource: null,
      lastLocationAt: null,
      enrollmentSession: null,
      imeiUnit: { imei: null },
      policyState: null,
      commands: [],
    });
    const view = await service.getDashboard(tenantCtx, 'd1');
    expect(view.agentReady).toBe(false);
  });
```

- [ ] **Step 2: Run — expect FAIL** (property missing)

```bash
cd backend && pnpm exec jest src/devices/device-lifecycle.service.spec.ts -t "agentReady|dashboard fields" --no-cache 2>&1 | tail -40
```

- [ ] **Step 3: Implement in `getDashboard` return**

```typescript
      agentReady:
        Boolean(device.agentTokenHash?.trim()) &&
        (device.status === DeviceLifecycleStatus.ENROLLED ||
          device.status === DeviceLifecycleStatus.ACTIVE),
```

(`DeviceLifecycleStatus` already imported in this file.)

- [ ] **Step 4: Run — expect PASS**

```bash
cd backend && pnpm exec jest src/devices/device-lifecycle.service.spec.ts -t "agentReady|dashboard fields" --no-cache 2>&1 | tail -30
```

---

### Task 3: Merchant i18n + command panel UI (TDD)

**Files:**
- Modify: `apps/merchant-web/src/i18n.ts`
- Modify: `apps/merchant-web/src/device-command-panel.tsx`
- Modify: `apps/merchant-web/src/device-command-panel.spec.tsx`
- Modify: `apps/merchant-web/src/device-status-panel.tsx`
- Modify: `apps/merchant-web/src/device-status-panel.spec.tsx` (fixture only if needed)

- [ ] **Step 1: Add i18n keys**

Thai (near other `deviceCommand.*`):

```typescript
  'deviceCommand.agentNotReady':
    'เครื่องยังไม่พร้อมรับคำสั่ง — ต้อง enroll / check-in ใหม่ก่อน',
```

English:

```typescript
  'deviceCommand.agentNotReady':
    'Device is not ready for commands — re-enroll / check-in first',
```

- [ ] **Step 2: Failing UI test**

```typescript
  it('disables enqueue form when agentReady is false', async () => {
    vi.stubGlobal('fetch', fetchMock);
    const container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root.render(
        <I18nProvider>
          <DeviceCommandPanel
            deviceId="705f8cff-0000-4000-8000-000000000001"
            agentReady={false}
          />
        </I18nProvider>,
      );
    });

    expect(container.textContent).toMatch(/not ready|ยังไม่พร้อม/i);
    const submit = container.querySelector('button[type="submit"]') as HTMLButtonElement | null;
    expect(submit?.disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });
```

Update existing panel tests to pass `agentReady={true}`.

- [ ] **Step 3: Run merchant test — expect FAIL**

```bash
cd apps/merchant-web && pnpm exec vitest run src/device-command-panel.spec.tsx 2>&1 | tail -40
```

- [ ] **Step 4: Implement panel + wire from status panel**

`DeviceCommandPanel` props:

```typescript
export function DeviceCommandPanel({
  deviceId,
  agentReady = true,
  onEnqueued,
}: {
  deviceId: string;
  agentReady?: boolean;
  onEnqueued?: () => void;
}) {
```

When `!agentReady`: show `<Alert tone="warning">{t('deviceCommand.agentNotReady')}</Alert>`, disable Select/Input/Button (`disabled={!agentReady || busy}`), skip submit early.

On API error, if `err instanceof ApiError` and message includes `DEVICE_AGENT_NOT_READY`, set error to `t('deviceCommand.agentNotReady')`.

`DeviceDashboard` type: add `agentReady: boolean`.

In `DeviceStatusPanel`:

```tsx
<DeviceCommandPanel
  deviceId={deviceId}
  agentReady={dash?.agentReady ?? false}
  onEnqueued={() => void refresh()}
/>
```

(Use `false` while loading so we do not enable enqueue before knowing readiness.)

- [ ] **Step 5: Run merchant tests — expect PASS**

```bash
cd apps/merchant-web && pnpm exec vitest run src/device-command-panel.spec.tsx src/device-status-panel.spec.tsx 2>&1 | tail -40
```

Update status panel fixture(s) with `agentReady: true` if TypeScript/tests break.

---

### Task 4: Verification

- [ ] **Step 1: Run focused backend + merchant suites**

```bash
cd backend && pnpm exec jest src/devices/device-commands.service.spec.ts src/devices/device-lifecycle.service.spec.ts --no-cache
cd apps/merchant-web && pnpm exec vitest run src/device-command-panel.spec.tsx src/device-status-panel.spec.tsx
```

Expected: all pass.

- [ ] **Step 2: Mark spec status Implemented** in  
  `docs/superpowers/specs/2026-12-08-device-command-agent-ready-gate-design.md`

- [ ] **Step 3: Commit only if user requests**

---

## Spec coverage check

| Spec item | Task |
|-----------|------|
| G-1 / G-2 / G-3 enqueue gate | Task 1 |
| G-4 `agentReady` on dashboard | Task 2 |
| G-5 / G-6 Merchant UI + error map | Task 3 |
| Unit/vitest coverage | Tasks 1–4 |
| No DPC / no staging wipe | Out of scope (honored) |
