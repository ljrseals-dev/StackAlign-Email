# @stackalign/marketing-send-bridge

Durable internal send adapter for Marketing Studio. It implements the campaign engine's backend contract and persists jobs to a dedicated Dexie `marketingOutbox` store. A server integration implements `MailServerSubmissionPort` and forwards the message to the StackAlign mail-server submission service.

This package does not import the mail client's sync engine, JMAP adapter, or mail store. It does not implement SMTP or JMAP. The server-side submission port owns those details. Jobs are keyed by stable idempotency key and retried after stale dispatch leases; the receiving submission service must enforce the same key to close the crash/retry window.
