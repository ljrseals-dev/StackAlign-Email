import { blockRegistry, sanitizeBlockProps } from "../registry";
import type { PageDocument } from "../schema";

const escAttr = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Deterministic, table-based email markup. No tracking pixels or remote scripts are emitted. */
export function renderEmail(document: PageDocument): string {
  const rows = document.blocks.map((block) => {
    const def = blockRegistry[block.type];
    const safeProps = sanitizeBlockProps(block);
    const props = escAttr(JSON.stringify(safeProps));
    const rendered = def.renderEmail(safeProps);
    return rendered.replace("<tr>", `<tr data-stackalign-block-id="${escAttr(block.id)}" data-stackalign-block-type="${block.type}" data-stackalign-props="${props}">`);
  }).join("");
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeText(document.title)}</title></head><body style="margin:0;padding:0;background-color:#f4f6fa;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;border-collapse:collapse;background-color:#f4f6fa;"><tr><td align="center" style="padding:24px 12px;"><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;border-collapse:collapse;background-color:#ffffff;">${rows}</table></td></tr></table></body></html>`;
}
function escapeText(value: string): string { return value.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!); }
