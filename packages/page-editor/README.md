# @stackalign/page-editor — M1

Typed visual page editor shared by future email campaigns and web funnels. It is isolated from the mail synchronization implementation and uses only the security sanitizer boundary for the explicit `html` block.

## Public API

- `PageDocument`, `PageBlock`, `createPageDocument`, `normalizePageDocument`
- `BlockDefinition`, `blockRegistry`, `createBlock`
- `renderEmail(document)`: deterministic table-based email HTML with inline CSS
- `renderWeb(document)`: semantic React tree; pair with `webEditorCss`
- `importEmailHtml(html)`: imports StackAlign-authored email exports using typed metadata
- `savePageDocument`, `loadPageDocument`, `listPageDocuments`: IndexedDB persistence
- `PageEditor`: React visual editor

## Run

- Mail client: `pnpm dev`
- Marketing Studio editor: `http://127.0.0.1:5173/marketing.html`
- Unit tests: `pnpm test`
- Browser tests: `pnpm test:e2e`
- Typecheck/build: `pnpm typecheck && pnpm build`

The HTML block is the only raw-HTML input and is passed through the existing `sanitizeEmailHtml` security function in both renderers. Other blocks are rendered from typed props. No third-party tracking pixel is generated.

## M1 boundaries

This package does not import `sync-engine`, `jmap-client`, `imap-adapter`, or `storage`. It does not send email, manage audiences, or implement campaign lifecycle. Those belong to later milestones.
