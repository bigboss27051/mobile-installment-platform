# Plan: LINE HTTP Messaging Adapter

> **For agentic workers:** TDD. Default provider stays sandbox.

**Spec:** `docs/superpowers/specs/2026-12-01-line-http-messaging-adapter-design.md`

## Files

| File | Role |
|------|------|
| `backend/src/common/notifications/line-webhook-signature.ts` | Shared HMAC sign/verify |
| `backend/src/common/notifications/sandbox-line.adapter.ts` | Use shared verify; keep no-op send |
| `backend/src/common/notifications/http-line.adapter.ts` | Real push |
| `backend/src/common/notifications/http-line.adapter.spec.ts` | Mock fetch |
| `backend/src/common/notifications/notifications.module.ts` | Provider switch |
| `.env.example` / `.env.staging.example` | `LINE_MESSAGING_PROVIDER` |
| `docs/project-management/DECISION-LOG.md` | D-090 |
| `docs/project-management/TASK-BACKLOG.md` | R3-P0-006 |

## Tasks

1. Extract signature helper; update sandbox adapter + tests
2. RED/GREEN HttpLineAdapter (push)
3. Wire module factory
4. Docs/env; set staging `LINE_MESSAGING_PROVIDER=http` and rebuild api
