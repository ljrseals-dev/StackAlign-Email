# M3 validation ledger

| Check | Status | Evidence / limitation |
|---|---|---|
| Campaign lifecycle state machine | IMPLEMENTED | `CampaignEngine` validates allowed transitions |
| Past schedule rejection | IMPLEMENTED | `validateSchedule` and Vitest case |
| Compliance gate before scheduled → sending | IMPLEMENTED | `dispatchDue` calls `AudienceManager.canSend` before atomic state transition |
| Resume compliance check | IMPLEMENTED | `resume` rechecks gate before transition |
| Stable send idempotency key | IMPLEMENTED | `stackalign-campaign:<campaignId>:<contactId>` |
| Durable internal outbox | IMPLEMENTED | Dexie `marketingOutbox`, unique idempotency index |
| SMTP/JMAP isolation | IMPLEMENTED | submission port only; no protocol imports in marketing packages |
| A/B deterministic split and assignment | IMPLEMENTED | seeded hash functions |
| Winner metric | IMPLEMENTED | click counts only; no opens input |
| Optional remainder send | IMPLEMENTED | winner variant and one-shot guard |
| Hourly rate limit | IMPLEMENTED | in-process rolling window; shared limiter required for multi-worker production |
| Timezone 09:00 helper | IMPLEMENTED | IANA timezone wall-clock resolution |
| Playwright +60s exactly-once scenario | AUTHORED / NOT RUN | `tests/e2e/campaign-scheduling.spec.ts`; Playwright unavailable |
| Vitest | NOT RUN | dependencies not installed |
| Full typecheck/build | NOT RUN | dependencies not installed; registry unavailable |
| Real StackAlign mail-server submission | REQUIRES-INTEGRATION | implement `MailServerSubmissionPort` on trusted server side |
