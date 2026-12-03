# StackAlign Marketing Studio — local merge ledger

This ledger records local Git integration in the reconstructed StackAlign workspace. It does not claim that GitHub PRs were opened or merged, and it does not claim integration against an unavailable v1.0 stable-mail repository.

| Milestone | Feature commit | Local merge commit | State |
|---|---|---|---|
| M1 — Page Editor Foundation | `ca78a06` | `1bbda4d` | Source merged locally; CI validation pending |
| M2 — Audience Manager + Consent Gate | `fca73a8` | `da958b9` | Source merged locally; CI validation pending |
| M3 — Campaign Engine + Internal Send Boundary | `b50e5b7` | `d7fffab` | Source merged locally; full CI and server submission integration pending |
| M4 — Marketing Platform Connectors | `marketing/m4-connectors` (working tree; no Git commit available in reconstructed ZIP) | Not recorded | Source implemented in working tree; automated test execution and live provider integration pending |

Follow-up test correction: `9cbdb82` fixes a shared fixture scope in the M1 renderer test suite.

## Protected packages

The local merge contains no changes under `packages/sync-engine`, `packages/jmap-client`, or `packages/storage`. Marketing source under `packages/page-editor`, `packages/audience-manager`, `packages/campaign-engine`, `packages/marketing-send-bridge`, and `apps/marketing` has no imports from those packages.

## Baseline qualification

The source tree is based on the reconstructed StackAlign C2 v0.2.0 workspace, not the requested production v1.0 stable-mail repository. The local merges therefore prove package isolation against this available baseline only. Rebase/cherry-pick onto the real v1.0 source and verify its stable `domain`, `crypto`, `html-sanitizer`, and `security` package contracts before upstream integration.

## Validation qualification

The container has no installed workspace dependencies and cannot resolve `registry.npmjs.org` (`EAI_AGAIN`). TypeScript syntax transpilation completed for 58 TypeScript files with zero syntax diagnostics. The M2 core source passed a focused typecheck against temporary local Dexie/React API declarations; this is not a substitute for checking against the actual dependency types. Jurisdiction date helpers passed direct runtime smoke checks. Vitest, full `pnpm typecheck`, Playwright, Vite production build, and real Gmail/Outlook rendering remain unverified.

## M3 qualification

M3 introduces a dedicated campaign database and a separate `marketingOutbox`. The campaign engine delegates to `CampaignSendBackend`; `@stackalign/marketing-send-bridge` persists jobs and calls an injected `MailServerSubmissionPort`. A concrete server-side port connected to the StackAlign mail submission service is not present in this reconstructed workspace. The rate limiter is in-process and per campaign; production multi-worker sending requires a shared reservation store and server-side idempotency. The +60-second Playwright acceptance scenario is authored but has not run.


## M4 qualification

M4 adds server-side contact adapters for Mailchimp, HubSpot, and ActiveCampaign plus a provider-neutral webhook ingestion contract. The adapters do not create provider subscriptions or send campaigns. Every external contact carries `localConsent: "unknown"`; import into a sendable StackAlign audience still requires independently captured consent and `AudienceManager.canSend()`. Provider webhook signature verification, durable event storage, OAuth lifecycle, secret management, suppression reconciliation, and sandbox contract tests remain integration work. See `M4-PR-SUMMARY.md` and `M4-VALIDATION.md`.
