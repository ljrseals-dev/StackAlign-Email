# M1 — Page Editor Foundation

## Architecture

`packages/page-editor` owns the versioned `PageDocument` model, the eight-block registry, email and web renderers, HTML import, IndexedDB autosave, and React editor. The marketing editor is served as a separate Vite entry at `/marketing.html`; the existing mail application entry remains `index.html`.

## Rendering

Email output uses nested presentation tables, explicit inline styles, escaped typed text and attributes, and no tracking pixels. Each StackAlign-authored content row carries block identity and serialized typed props to support deterministic import. The `html` block alone accepts raw HTML and always passes through `sanitizeEmailHtml`.

Web output uses semantic headings, paragraphs, images, anchors, sections, and a main landmark. `webEditorCss` is provided separately from the document renderer.

## Editor

The editor supports drag/drop and click-to-add for heading, paragraph, image, button, divider, spacer, columns, and sanitized HTML blocks. The property inspector edits typed block properties. The command stack supports undo/redo; IndexedDB stores document snapshots locally.

## Compatibility and validation

The currently available repository baseline is the reconstructed v0.2.0 scaffold, not the v1.0 mail-client source described in the product brief. M1 therefore uses the existing `packages/security/src/sanitizer.ts` as its sanitizer boundary and does not claim v1.0 integration. Gmail and Outlook rendering still requires actual mailbox-client visual testing; deterministic fixtures validate the generated HTML structure, not provider rendering behavior.
