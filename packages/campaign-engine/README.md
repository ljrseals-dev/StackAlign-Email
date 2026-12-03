# @stackalign/campaign-engine — M3

Campaign lifecycle, compliance-gated dispatch, timezone scheduling, deterministic A/B assignment, and a backend-neutral send boundary.

## Package boundary

This package imports only `@stackalign/audience-manager` and Dexie. It does **not** import the mail client's sync engine, JMAP adapter, or mail store. It contains no SMTP implementation. `CampaignSendBackend` is the narrow boundary to an internal StackAlign mail-server submission service or an external ESP connector.

## Lifecycle

`draft → scheduled → sending → paused → sending → sent`

Only the engine can persist lifecycle transitions. `schedule()` rejects timestamps at or before the current clock. `dispatchDue()` rechecks `AudienceManager.canSend()` immediately before atomically claiming `scheduled → sending`. Any compliance blocker throws `COMPLIANCE_BLOCKED` and leaves the campaign scheduled. `resume()` performs the same compliance check before returning a paused campaign to sending.

## Sending and idempotency

A send job has a stable ID (`campaignId:contactId`) and idempotency key (`stackalign-campaign:campaignId:contactId`). Jobs are persisted before backend submission. A Dexie transaction claims each queued job as `dispatching`, preventing two local workers from claiming the same job concurrently. The backend must also honor the idempotency key across process crashes and distributed workers. Queued/failed jobs can be retried through `drainPending()`.

The engine delegates each job to `CampaignSendBackend.enqueue()`. An internal implementation must call the mail server's submission service through a separately owned adapter; it must not expose JMAP or SMTP details to this package.

## Scheduling

`sendAt` is an absolute epoch-millisecond instant. `scheduleForRecipientLocalNineAm()` resolves the next 09:00 wall-clock time in an IANA timezone, accounting for the applicable UTC offset and daylight-saving rules. For heterogeneous recipient timezones, the caller should group recipients by timezone and create separate scheduled dispatch batches; one campaign has one schedule instant.

## A/B testing

`splitAbTest()` creates a deterministic sample/remainder split for a fixed seed. Variant assignment is deterministic per contact. `selectAbTestWinner()` accepts click counts only—there is no opens argument or open-based winner path. `sendAbTestRemainder()` sends remaining contacts using the selected winning variant and is guarded against a second remainder dispatch.

## Rate limiting

`HourlyRateLimiter` enforces a rolling one-hour cap within the current engine process. It is an in-memory limiter, not a distributed reputation service. Production multi-worker deployments must replace or wrap it with a shared atomic reservation store and align the cap with the mail server's reputation policy.

## Validation

Run `pnpm test -- packages/campaign-engine/tests/campaign-engine.test.ts` and `pnpm typecheck` from the repository root. Tests cover future schedule enforcement, state transitions, compliance re-check before sending, idempotency identifiers, pause/resume, deterministic A/B split and variant assignment, click-based winner selection, remainder dispatch, and local 09:00 scheduling.
