# Known issues and spec conflicts

1. **canSend uses the recipient's postal address.** CAN-SPAM requires the *sender's* physical address. Funnel opt-in contacts have no postal address and are therefore blocked from campaigns. Proposed fix: move the postal-address check to a sender profile in the gate. Not changed silently.
2. **Protected sync core edited.** `packages/sync-engine/src/outbox.ts` was given an explicit `StoredMutation` type and `toMutation()` mapper to fix baseline type errors. Behaviour is unchanged; this deviates from "do not modify sync core" and should be reviewed.
3. **Rebrand changed IndexedDB names** (`aegis-*` → `stackalign-*`); existing local data is not migrated.
4. **Scheduler fix.** `dispatchScheduledDue` previously stopped at the first blocked campaign; it now processes all due campaigns and rethrows the first error.
5. No auth, no submission service, no payments (see README).
6. ESP fixtures are hand-authored; verify against live sandboxes before production use.
7. The lazy Dexie "database" chunk is ~33 KB gzip (not in the initial bundle).
8. Not done: SBOM, release workflow, per-provider setup guides, threat-model document. Lint: 2 `no-explicit-any` warnings remain (page-editor); `any` is allowed in tests.
