# Design: LINE HTTP Messaging Adapter (staging send)

**Date:** 2026-12-01  
**Status:** Approved via user “ทำ” after sandbox no-reply diagnosis  
**Amends:** D-066 (sandbox-only send) for opt-in HTTP push

## Problem

Staging webhook receives and processes LINE events (`LINK`, `ยอด`, `Next`) and marks customer links ACTIVE, but `SandboxLineAdapter.sendTextMessage` returns a fake id and never calls Messaging API — chat stays silent.

## Goal

Opt-in real text push to LINE users using the tenant channel access token already stored encrypted. CI and local default remain sandbox.

## Non-goals

- Unified Inbox / chat CRM
- Claiming full “production LINE” compliance pack complete
- Changing webhook URL shape or link/token flows
- Switching reply API to `replyToken` (push is enough; port already has `toLineUserId`)

## Approaches

| | Approach | Pros | Cons |
|---|----------|------|------|
| A | `LINE_MESSAGING_PROVIDER=sandbox\|http` + `HttpLineAdapter` (push) | Matches `PAYMENT_PROVIDER`; CI safe; small surface | Push uses messaging quota |
| B | Always HTTP when token present | No env | Breaks CI / accidental live send |
| C | replyToken-only path | Slightly cheaper | Requires port + webhook changes |

**Chosen: A.**

## Design

1. Extract shared `signLineWebhook` / `verifyLineWebhookSignature` (same HMAC as today).
2. `HttpLineAdapter`:
   - `verifyWebhookSignature` → shared helper
   - `sendTextMessage` → `POST https://api.line.me/v2/bot/message/push` with `Authorization: Bearer {accessToken}`, body `{ to, messages: [{ type: 'text', text }] }`; return first `sentMessages[].id` or throw on non-OK
3. `NotificationsModule` factory selects adapter from `LINE_MESSAGING_PROVIDER` (default `sandbox`).
4. Env examples + staging: `LINE_MESSAGING_PROVIDER=http`.
5. Decision D-090; backlog R3-P0-006 → partial (HTTP push for pilot staging).

## Success

- Unit tests: signature + mocked fetch push success/failure
- Staging with `http`: after `ยอด`, customer sees Thai balance reply in OA chat
