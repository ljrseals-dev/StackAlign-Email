import { createElement } from "react";
import { blockRegistry } from "../registry";
import type { PageDocument } from "../schema";

export function renderWeb(document: PageDocument) {
  return createElement("main", { className: "stackalign-page", "data-page-id": document.id },
    createElement("h1", { className: "stackalign-page-title" }, document.title),
    ...document.blocks.map((block) => createElement("section", { key: block.id, "data-block-id": block.id, "data-block-type": block.type, className: `stackalign-block stackalign-block-${block.type}` }, blockRegistry[block.type].renderWeb(block.props)))
  );
}

export const webEditorCss = `.stackalign-page{max-width:960px;margin:0 auto;padding:48px 24px;font-family:Inter,system-ui,sans-serif;color:#182033}.stackalign-page-title{font-size:14px;color:#778198;font-weight:600}.stackalign-block{margin:12px 0}.stackalign-button{display:inline-block;padding:14px 24px;border-radius:8px;background:#2457d6;color:white;text-decoration:none;font-weight:700}.stackalign-columns{display:grid;grid-template-columns:1fr 1fr;gap:24px}@media(max-width:640px){.stackalign-columns{grid-template-columns:1fr}}`;
