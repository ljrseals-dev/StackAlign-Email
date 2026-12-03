# M1 validation record

## Implemented in source

- Versioned `PageDocument` schema and stable block IDs.
- Eight typed block definitions and a registry.
- React palette, drag/drop canvas, property inspector, undo/redo command history, IndexedDB autosave.
- Deterministic presentation-table email renderer with inline styles.
- Semantic web renderer and separately exported CSS.
- StackAlign email HTML importer that restores typed block props and IDs.
- Sanitizer boundary for the only raw-HTML block.
- Unit tests for registry, deterministic rendering, normalized round-trip, web semantics, and Gmail/Outlook wrapper fixtures.
- Playwright tests for drag/drop, editing, export, undo, and redo.
- Separate Vite HTML entry for Marketing Studio.

## Validation status

| Check | Status | Evidence |
|---|---|---|
| Source implementation | IMPLEMENTED | `packages/page-editor/src/` |
| Unit test suite | NOT RUN | Runtime dependencies are not installed in this workspace |
| TypeScript typecheck | NOT RUN | Runtime/development dependencies are not installed |
| Vite production build | NOT RUN | Runtime/development dependencies are not installed |
| Playwright browser tests | NOT RUN | Playwright package and browser binaries are not installed |
| Gmail / Outlook visual rendering | REQUIRES-HOST-TESTING | Fixtures validate markup structure only; no real mailbox screenshots were run |
| v1.0 stable mail package integration | BLOCKED / NOT CLAIMED | Available source baseline is v0.2.0 scaffold, not the specified v1.0 repository |

The attempt to resolve pnpm through Corepack could not reach the npm registry (`EAI_AGAIN registry.npmjs.org`). No tests are represented as passing. No changes were made to `packages/sync-engine`, `packages/jmap-client`, or `packages/storage` as part of M1.

## Post-merge static checks

- Shared fixture scope defect in `render-roundtrip.test.tsx` was corrected in commit `9cbdb82`.
- Workspace TypeScript syntax transpilation: 58 files, zero syntax diagnostics.
- Full Vitest/typecheck/build/Playwright suites remain unverified because dependencies and browser binaries are unavailable.
