import type { ReactNode } from "react";
import type { BlockProps, BlockType, PageBlock } from "./schema";
import { sanitizeEmailHtml } from "../../security/src/sanitizer";

export interface BlockField { name: string; label: string; kind: "text" | "url" | "number" | "textarea"; }
export interface BlockDefinition<T extends BlockProps = BlockProps> {
  type: BlockType;
  label: string;
  defaultProps: T;
  fields: BlockField[];
  renderEmail(props: T): string;
  renderWeb(props: T): ReactNode;
}

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const attr = (v: unknown) => esc(v).replace(/`/g, "&#96;");
const cell = (content: string, style = "") => `<tr><td style="${style}">${content}</td></tr>`;
const textField = (name: string, label: string): BlockField => ({ name, label, kind: "text" });
export const safeUrl = (value: unknown, allowMailto = false): string => {
  const raw = String(value ?? "").trim();
  try {
    const url = new URL(raw);
    const allowed = allowMailto ? ["https:", "http:", "mailto:", "tel:"] : ["https:", "http:"];
    return allowed.includes(url.protocol) ? raw : "#";
  } catch { return "#"; }
};

export const blockRegistry: Record<BlockType, BlockDefinition<Record<string, unknown>>> = {
  heading: { type: "heading", label: "Heading", defaultProps: { text: "A compelling headline", level: 1, align: "left" }, fields: [textField("text", "Text"), { name: "level", label: "Heading level", kind: "number" }, textField("align", "Alignment")], renderEmail: (p) => cell(`<h${Math.min(6, Math.max(1, Number(p.level) || 1))} style="margin:0;font-family:Arial,sans-serif;font-size:32px;line-height:1.2;font-weight:700;text-align:${safeAlign(p.align)}">${esc(p.text)}</h${Math.min(6, Math.max(1, Number(p.level) || 1))}>`, "padding:18px 24px;"), renderWeb: (p) => { const n = Math.min(6, Math.max(1, Number(p.level) || 1)); return <>{n === 1 ? <h1 style={{ textAlign: safeAlign(p.align) }}>{String(p.text)}</h1> : n === 2 ? <h2 style={{ textAlign: safeAlign(p.align) }}>{String(p.text)}</h2> : <h3 style={{ textAlign: safeAlign(p.align) }}>{String(p.text)}</h3>}</>; } },
  paragraph: { type: "paragraph", label: "Paragraph", defaultProps: { text: "Write a short, useful message for your audience.", align: "left" }, fields: [textField("text", "Text"), textField("align", "Alignment")], renderEmail: (p) => cell(`<p style="margin:0;font-family:Arial,sans-serif;font-size:16px;line-height:1.6;text-align:${safeAlign(p.align)}">${esc(p.text)}</p>`, "padding:12px 24px;"), renderWeb: (p) => <p style={{ textAlign: safeAlign(p.align) }}>{String(p.text)}</p> },
  image: { type: "image", label: "Image", defaultProps: { src: "https://example.com/image.jpg", alt: "Describe the image", width: 560 }, fields: [{ name: "src", label: "Image URL", kind: "url" }, textField("alt", "Alt text"), { name: "width", label: "Width", kind: "number" }], renderEmail: (p) => cell(`<img src="${attr(safeUrl(p.src))}" alt="${attr(p.alt)}" width="${Math.max(1, Math.min(1200, Number(p.width) || 560))}" style="display:block;width:100%;max-width:${Math.max(1, Math.min(1200, Number(p.width) || 560))}px;height:auto;border:0;" />`, "padding:12px 24px;"), renderWeb: (p) => <img src={safeUrl(p.src)} alt={String(p.alt)} style={{ width: `${Math.max(1, Math.min(100, Number(p.width) / 5.6 || 100))}%`, height: "auto" }} /> },
  button: { type: "button", label: "Button", defaultProps: { text: "Get started", href: "https://example.com", align: "center" }, fields: [textField("text", "Label"), { name: "href", label: "Destination URL", kind: "url" }, textField("align", "Alignment")], renderEmail: (p) => cell(`<a href="${attr(safeUrl(p.href, true))}" style="display:inline-block;padding:14px 24px;background:#2457d6;color:#ffffff;text-decoration:none;border-radius:6px;font-family:Arial,sans-serif;font-size:15px;font-weight:700;">${esc(p.text)}</a>`, `padding:18px 24px;text-align:${safeAlign(p.align)};`), renderWeb: (p) => <div style={{ textAlign: safeAlign(p.align) }}><a href={safeUrl(p.href, true)} className="stackalign-button">{String(p.text)}</a></div> },
  divider: { type: "divider", label: "Divider", defaultProps: { color: "#d9deea", thickness: 1 }, fields: [textField("color", "Color"), { name: "thickness", label: "Thickness", kind: "number" }], renderEmail: (p) => cell(`<div style="height:${Math.max(1, Math.min(12, Number(p.thickness) || 1))}px;line-height:${Math.max(1, Math.min(12, Number(p.thickness) || 1))}px;background:${attr(p.color)};font-size:1px;">&nbsp;</div>`, "padding:12px 24px;"), renderWeb: (p) => <hr style={{ border: 0, height: `${Number(p.thickness) || 1}px`, background: String(p.color) }} /> },
  spacer: { type: "spacer", label: "Spacer", defaultProps: { height: 24 }, fields: [{ name: "height", label: "Height (px)", kind: "number" }], renderEmail: (p) => cell("&nbsp;", `height:${Math.max(1, Math.min(240, Number(p.height) || 24))}px;line-height:${Math.max(1, Math.min(240, Number(p.height) || 24))}px;font-size:1px;`), renderWeb: (p) => <div aria-hidden="true" style={{ height: `${Math.max(1, Math.min(240, Number(p.height) || 24))}px` }} /> },
  columns: { type: "columns", label: "Columns", defaultProps: { left: "Left column", right: "Right column" }, fields: [textField("left", "Left content"), textField("right", "Right content")], renderEmail: (p) => cell(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td width="50%" valign="top" style="padding:8px 12px 8px 0;font-family:Arial,sans-serif;">${esc(p.left)}</td><td width="50%" valign="top" style="padding:8px 0 8px 12px;font-family:Arial,sans-serif;">${esc(p.right)}</td></tr></table>`, "padding:12px 24px;"), renderWeb: (p) => <div className="stackalign-columns"><div>{String(p.left)}</div><div>{String(p.right)}</div></div> },
  html: { type: "html", label: "HTML (sanitized)", defaultProps: { html: "<p>Custom content</p>" }, fields: [{ name: "html", label: "HTML source", kind: "textarea" }], renderEmail: (p) => cell(sanitizeEmailHtml(String(p.html ?? "")), "padding:12px 24px;"), renderWeb: (p) => <div dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(String(p.html ?? "")) }} /> }
};

function safeAlign(value: unknown): "left" | "center" | "right" { return value === "center" || value === "right" ? value : "left"; }
export function createBlock(type: BlockType, id: string): PageBlock { const def = blockRegistry[type]; return { id, type, props: structuredClone(def.defaultProps) }; }

/** Returns props that are safe to serialize into exported/imported email markup: executable URL schemes are neutralized and html-block source is sanitized. */
export function sanitizeBlockProps(block: PageBlock): BlockProps {
  const props: BlockProps = { ...block.props };
  for (const key of ["href", "src"] as const) if (key in props) props[key] = safeUrl(props[key], key === "href");
  if (block.type === "html" && "html" in props) props.html = sanitizeEmailHtml(String(props.html ?? ""));
  return props;
}
