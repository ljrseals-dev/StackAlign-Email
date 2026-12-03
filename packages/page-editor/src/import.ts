import type { PageDocument, PageBlock, BlockType } from "./schema";

/** Imports StackAlign-authored email HTML, preserving stable ids and typed props. */
export function importEmailHtml(html: string, documentId = "imported-page", title = "Imported email"): PageDocument {
  if (typeof DOMParser === "undefined") throw new Error("importEmailHtml requires a DOMParser implementation");
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const blocks: PageBlock[] = Array.from(parsed.querySelectorAll("tr[data-stackalign-block-id][data-stackalign-block-type][data-stackalign-props]")).map((row) => {
    const type = row.getAttribute("data-stackalign-block-type") as BlockType;
    if (!["heading", "paragraph", "image", "button", "divider", "spacer", "columns", "html"].includes(type)) throw new Error(`Unsupported imported block type: ${type}`);
    const props = JSON.parse(row.getAttribute("data-stackalign-props") ?? "{}");
    return { id: row.getAttribute("data-stackalign-block-id")!, type, props };
  });
  const pageTitle = parsed.querySelector("title")?.textContent || title;
  return { schemaVersion: 1, id: documentId, title: pageTitle, mode: "email", blocks, updatedAt: new Date(0).toISOString() };
}
