# M1 Page Editor Foundation — PR summary

## Scope

Adds the standalone Marketing Studio page-editor package and a separate `marketing.html` Vite entry. The existing mail UI entry remains `index.html`.

## Changes

- `packages/page-editor`: typed versioned document model, runtime parser, eight block definitions, registry, deterministic email renderer, semantic web renderer, import parser, IndexedDB persistence, and React editor.
- `apps/marketing`: dedicated editor bootstrap and styling.
- `marketing.html`: separate editor entry point.
- `packages/page-editor/tests` and `tests/e2e/page-editor.spec.ts`: renderer, schema, sanitizer, compatibility fixture, drag/drop, export, undo/redo, and autosave tests.
- `docs/marketing`: M1 architecture and validation record.

## Protected boundaries

No imports from `sync-engine`, `jmap-client`, `imap-adapter`, or the mail storage package exist in the Marketing Studio source. No source files under those protected packages were edited.

## Merge record

M1 source was merged locally into `main` as merge commit `1bbda4d`. This is a source integration record, not a passing CI result. Test/typecheck/build/browser approval remains pending until dependencies and Playwright browsers can be installed. See `M1-VALIDATION.md`.
