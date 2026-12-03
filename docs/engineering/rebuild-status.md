# StackAlign Email — Rebuild and milestone status

**Working baseline:** v0.1.0 scaffold, rewritten incrementally from the source actually present in the workspace.

## Current session — C.2 incremental synchronization test foundation

Implemented in this source tree:

- A generation-aware incremental change log. `maxChangesPerPage: 0` retains the legacy one-page behavior; positive values cap each page and return a provisional state plus `hasMoreChanges`.
- A mock JMAP server with `Email/changes`, `Email/get`, and full-sync call counters.
- A storage schema migration from IndexedDB version 1 to version 2, preserving the existing outbox and preferences while adding email and sync-state stores.
- Atomic email-page replacement and sync cursor commit in one read-write transaction. A serialization failure aborts the transaction, including prior queued writes.
- An asynchronous gateway contract and sync engine supporting incremental pages and `cannotCalculateChanges` full-sync fallback.
- Unit coverage for paging, generation invalidation, migration preservation, two-page 600-change synchronization, full-sync fallback, and transaction rollback.
- A Playwright browser test that checks the 602-message result is rendered in the application.

## Validation status

| Check | Status | Detail |
|---|---|---|
| Source implementation | IMPLEMENTED | C.2 test foundation and sync path are present. |
| Unit tests | NOT RUN | Dependencies are not installed in this execution environment. |
| Playwright E2E | NOT RUN | Browser binaries and package dependencies are not installed. |
| Typecheck | BLOCKED | `tsc` was invoked, but project dependencies and their type declarations are absent; the resulting diagnostics are dominated by unresolved modules and JSX types. |
| Production build | NOT RUN | Requires dependency installation. |
| Security review | NOT CLAIMED | This is not a security certification or release gate. |

The environment could not reach the npm registry, and `pnpm`/Corepack could not provision pnpm. Do not interpret the presence of test files as a passing test result.

## Rebuild sequence

The following work remains separate and must be completed in dependency order, with one milestone per implementation session:

1. **A — Domain and protocol contracts:** finalize provider-neutral domain types, JMAP session/method contracts, error taxonomy, and contract tests.
2. **B — Durable local data layer:** complete account-scoped persistence, schema migration coverage, cache lifecycle, and repository tests.
3. **C — Baseline synchronization:** connect the JMAP adapter to the sync engine, implement initial/full sync and state recovery. C.2 is the focused pagination/atomicity test milestone implemented in this session; production adapter integration still needs verification.
4. **D — Offline outbox replay:** durable queue lifecycle, dependency ordering, conflict handling, and reconnect replay.
5. **E — Idempotent send:** durable send intent, stable idempotency keys, retry safety, and sent-state reconciliation.
6. **F — Composer and drafts:** compose workflow, draft persistence, undo, and scheduled send.
7. **G — PGP and PWA hardening:** isolated crypto worker, installability, offline lifecycle, and security review.
8. **H — v1.0 release candidate:** complete acceptance matrix, accessibility/performance checks, deployment documentation, and release artifacts.

## Explicit limitations

- This is not yet a complete production webmail client. Authentication, live JMAP account connection, mailbox/thread UI, server-backed send, full MIME processing, robust CSS policy, separate-origin email rendering, remote-image proxying, and PGP workflows remain incomplete.
- The current message list is not virtualized; large-mailbox performance targets are unverified.
- The mock server is an in-process test double, not a network service.
- The original project license remains MIT; no relicensing is implied.
