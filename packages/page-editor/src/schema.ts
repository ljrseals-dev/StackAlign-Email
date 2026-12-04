export const PAGE_DOCUMENT_VERSION = 1 as const;

export type BlockType = "heading" | "paragraph" | "image" | "button" | "divider" | "spacer" | "columns" | "html";
export type BlockProps = Record<string, unknown>;

export interface PageBlock<T extends BlockProps = BlockProps> {
  id: string;
  type: BlockType;
  props: T;
}

export interface PageDocument {
  schemaVersion: typeof PAGE_DOCUMENT_VERSION;
  id: string;
  title: string;
  mode: "email" | "web";
  blocks: PageBlock[];
  updatedAt: string;
}

export function createPageDocument(title = "Untitled page", mode: PageDocument["mode"] = "email"): PageDocument {
  return { schemaVersion: PAGE_DOCUMENT_VERSION, id: createId(), title, mode, blocks: [], updatedAt: new Date().toISOString() };
}

export function createId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `blk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizePageDocument(doc: PageDocument): PageDocument {
  return {
    schemaVersion: PAGE_DOCUMENT_VERSION,
    id: doc.id,
    title: doc.title.trim(),
    mode: doc.mode,
    updatedAt: doc.updatedAt,
    blocks: doc.blocks.map((block) => ({ id: block.id, type: block.type, props: sortObject(block.props) }))
  };
}

function sortObject<T>(value: T): T {
  if (Array.isArray(value)) return value.map(sortObject) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, sortObject(v)])) as T;
  return value;
}


export function parsePageDocument(input: unknown): PageDocument {
  if (!input || typeof input !== "object") throw new Error("PageDocument must be an object");
  const value = input as Record<string, unknown>;
  if (value.schemaVersion !== PAGE_DOCUMENT_VERSION) throw new Error(`Unsupported PageDocument schema version: ${String(value.schemaVersion)}`);
  if (typeof value.id !== "string" || !value.id.trim()) throw new Error("PageDocument id is required");
  if (typeof value.title !== "string") throw new Error("PageDocument title must be a string");
  if (value.mode !== "email" && value.mode !== "web") throw new Error("PageDocument mode must be email or web");
  if (typeof value.updatedAt !== "string") throw new Error("PageDocument updatedAt must be a string");
  if (!Array.isArray(value.blocks)) throw new Error("PageDocument blocks must be an array");
  const seen = new Set<string>();
  const validTypes: BlockType[] = ["heading", "paragraph", "image", "button", "divider", "spacer", "columns", "html"];
  const blocks = value.blocks.map((candidate, index): PageBlock => {
    if (!candidate || typeof candidate !== "object") throw new Error(`Block ${index} must be an object`);
    const block = candidate as Record<string, unknown>;
    if (typeof block.id !== "string" || !block.id.trim() || seen.has(block.id)) throw new Error(`Block ${index} has a missing or duplicate id`);
    if (typeof block.type !== "string" || !validTypes.includes(block.type as BlockType)) throw new Error(`Block ${index} has an unsupported type`);
    if (!block.props || typeof block.props !== "object" || Array.isArray(block.props)) throw new Error(`Block ${index} props must be an object`);
    seen.add(block.id);
    return { id: block.id, type: block.type as BlockType, props: block.props as BlockProps };
  });
  return { schemaVersion: PAGE_DOCUMENT_VERSION, id: value.id, title: value.title, mode: value.mode, updatedAt: value.updatedAt, blocks };
}
