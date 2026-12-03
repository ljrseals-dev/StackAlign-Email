# C.2 — Incremental synchronization and atomic persistence

## Change summary

`apps/mock-jmap-server/src/incremental.ts` implements a bounded page size. A zero page size preserves single-page responses. Nonzero limits return a page-local state token and `hasMoreChanges`; generation identifiers invalidate cursors after a change-log reset.

`packages/sync-engine/src/mail-sync.ts` consumes asynchronous or synchronous gateway methods. Each changes page is followed by one `Email/get` request, then email data and the new state are committed together. A `cannotCalculateChanges` response triggers a full sync and replaces the account snapshot.

`packages/storage/src/database.ts` upgrades IndexedDB v1 to v2 without dropping the mutations/preferences stores. Email replacement and sync-state writes share a transaction. Serialization occurs while that transaction is active; a malformed later summary aborts earlier writes and leaves the previous state intact.

## Acceptance tests authored

- `tests/unit/incremental-log.test.ts`
- `tests/unit/incremental-sync.test.ts`
- `tests/e2e/incremental-sync.spec.ts`

The browser test hydrates the real React message list with the sync result through a development-only event and asserts that all 602 rows and the count are rendered. The sync engine and pagination call counts are exercised in the same test process before the browser assertion.

## Validation caveat

Tests and typecheck have not passed in this environment; they have not been run because dependencies are absent and the package registry was unreachable. The source is delivered for execution in a provisioned Node/pnpm environment. No release certification is claimed.
