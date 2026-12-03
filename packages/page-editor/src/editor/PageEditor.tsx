import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { blockRegistry, createBlock } from "../registry";
import { createId, createPageDocument, type BlockType, type PageBlock, type PageDocument } from "../schema";
import { renderEmail } from "../renderers/email";
import { savePageDocument, loadPageDocument } from "../storage/autosave";
import "./page-editor.css";

interface Snapshot { document: PageDocument; selectedId: string | null; }
const types = Object.keys(blockRegistry) as BlockType[];

export function PageEditor({ initialDocument }: { initialDocument?: PageDocument }) {
  const [document, setDocument] = useState<PageDocument>(() => {
    if (initialDocument) return initialDocument;
    const starter = createPageDocument("Spring campaign", "email");
    return { ...starter, id: "stackalign-marketing-studio-default" };
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [saved, setSaved] = useState("Saved locally");
  const [exported, setExported] = useState(false);
  const history = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const selected = useMemo(() => document.blocks.find((b) => b.id === selectedId) ?? null, [document.blocks, selectedId]);

  useEffect(() => { let alive = true; loadPageDocument(document.id).then((stored) => { if (alive && stored && !initialDocument) setDocument(stored); }).catch(() => setSaved("Autosave unavailable")); return () => { alive = false; }; }, [document.id, initialDocument]);
  useEffect(() => {
    setSaved("Saving…");
    const timer = window.setTimeout(() => { savePageDocument({ ...document, updatedAt: new Date().toISOString() }).then(() => setSaved("Saved locally")).catch(() => setSaved("Save failed")); }, 350);
    return () => window.clearTimeout(timer);
  }, [document]);

  const commit = useCallback((next: PageDocument, nextSelected = selectedId) => {
    history.current.push({ document, selectedId });
    if (history.current.length > 100) history.current.shift();
    future.current = [];
    setDocument({ ...next, updatedAt: new Date().toISOString() });
    setSelectedId(nextSelected);
  }, [document, selectedId]);

  const addBlock = (type: BlockType, index = document.blocks.length) => {
    const block = createBlock(type, createId());
    const blocks = [...document.blocks]; blocks.splice(index, 0, block);
    commit({ ...document, blocks }, block.id);
  };
  const updateBlock = (id: string, name: string, value: unknown) => commit({ ...document, blocks: document.blocks.map((block) => block.id === id ? { ...block, props: { ...block.props, [name]: value } } : block) });
  const undo = () => { const prev = history.current.pop(); if (!prev) return; future.current.push({ document, selectedId }); setDocument(prev.document); setSelectedId(prev.selectedId); };
  const redo = () => { const next = future.current.pop(); if (!next) return; history.current.push({ document, selectedId }); setDocument(next.document); setSelectedId(next.selectedId); };
  const exportHtml = () => { const blob = new Blob([renderEmail(document)], { type: "text/html;charset=utf-8" }); const url = URL.createObjectURL(blob); const a = window.document.createElement("a"); a.href = url; a.download = `${document.title.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "stackalign-email"}.html`; a.click(); URL.revokeObjectURL(url); setExported(true); };

  return <div className="stackalign-editor" aria-label="StackAlign Page Editor">
    <header className="stackalign-editor-topbar"><div className="stackalign-editor-brand"><span className="stackalign-editor-mark">A</span><div><strong>StackAlign Studio</strong><small>Page editor</small></div></div><input aria-label="Page title" className="stackalign-title-input" value={document.title} onChange={(e) => commit({ ...document, title: e.target.value })} /><div className="stackalign-editor-actions"><button onClick={undo} disabled={!history.current.length} aria-label="Undo">↶ Undo</button><button onClick={redo} disabled={!future.current.length} aria-label="Redo">↷ Redo</button><span className="stackalign-save-state" role="status">{saved}</span><button className="stackalign-export" onClick={exportHtml}>Export email HTML</button></div></header>
    <div className="stackalign-editor-layout">
      <aside className="stackalign-palette"><div className="stackalign-panel-heading">BLOCKS <span>8</span></div><p>Drag a block onto the canvas or click to add.</p><div className="stackalign-block-palette">{types.map((type) => <button key={type} draggable onDragStart={(e) => { e.dataTransfer.setData("application/x-stackalign-block", type); e.dataTransfer.effectAllowed = "copy"; }} onClick={() => addBlock(type)}><span className={`stackalign-block-glyph glyph-${type}`}>{glyph(type)}</span>{blockRegistry[type].label}<span className="stackalign-add">+</span></button>)}</div><div className="stackalign-palette-foot">Typed blocks · responsive output</div></aside>
      <main className="stackalign-workspace"><div className="stackalign-canvas-toolbar"><div><span className="stackalign-live-dot" /> Email canvas <small>600 px</small></div><span>Drag blocks to compose</span></div><div className="stackalign-canvas-scroll"><div className="stackalign-email-canvas" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const type = e.dataTransfer.getData("application/x-stackalign-block") as BlockType; if (types.includes(type)) addBlock(type); }}><div className="stackalign-email-canvas-head"><span>EMAIL PREVIEW</span><span>600 px · Desktop</span></div>{document.blocks.length === 0 ? <div className="stackalign-empty-canvas" onClick={() => addBlock("heading")}><div className="stackalign-empty-icon">＋</div><strong>Start with a block</strong><span>Choose a block from the left panel or drag it here.</span></div> : document.blocks.map((block) => <CanvasBlock key={block.id} block={block} selected={selectedId === block.id} onSelect={() => setSelectedId(block.id)} onRemove={() => commit({ ...document, blocks: document.blocks.filter((b) => b.id !== block.id) }, null)} />)}<div className="stackalign-drop-tail" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const type = e.dataTransfer.getData("application/x-stackalign-block") as BlockType; if (types.includes(type)) addBlock(type); }}>＋ Drop another block</div></div></div></main>
      <aside className="stackalign-inspector"><div className="stackalign-panel-heading">PROPERTIES</div>{selected ? <><div className="stackalign-selected-block"><span className={`stackalign-block-glyph glyph-${selected.type}`}>{glyph(selected.type)}</span><div><strong>{blockRegistry[selected.type].label}</strong><small>Selected block</small></div></div><div className="stackalign-fields">{blockRegistry[selected.type].fields.map((field) => <label key={field.name}>{field.label}{field.kind === "textarea" ? <textarea value={String(selected.props[field.name] ?? "")} onChange={(e) => updateBlock(selected.id, field.name, e.target.value)} rows={6} /> : <input type={field.kind === "number" ? "number" : field.kind === "url" ? "url" : "text"} value={String(selected.props[field.name] ?? "")} onChange={(e) => updateBlock(selected.id, field.name, field.kind === "number" ? Number(e.target.value) : e.target.value)} />}</label>)}</div><button className="stackalign-delete-block" onClick={() => commit({ ...document, blocks: document.blocks.filter((b) => b.id !== selected.id) }, null)}>Delete block</button></> : <div className="stackalign-inspector-empty"><div>⌁</div><strong>No block selected</strong><span>Select a block on the canvas to edit its content and settings.</span></div>}<div className="stackalign-inspector-foot"><span className="stackalign-check">✓</span> Changes autosave to this device</div></aside>
    </div>{exported && <span className="stackalign-sr-only" role="status">Email HTML export started</span>}
  </div>;
}

function CanvasBlock({ block, selected, onSelect, onRemove }: { block: PageBlock; selected: boolean; onSelect(): void; onRemove(): void }) {
  const def = blockRegistry[block.type];
  return <div className={`stackalign-canvas-block ${selected ? "is-selected" : ""}`} onClick={onSelect} role="button" tabIndex={0} aria-label={`Edit ${def.label}`} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") onSelect(); }}><div className="stackalign-block-hover-label">{def.label}</div><button className="stackalign-block-remove" aria-label={`Delete ${def.label}`} onClick={(e) => { e.stopPropagation(); onRemove(); }}>×</button><div className="stackalign-canvas-block-content">{def.renderWeb(block.props)}</div></div>;
}
function glyph(type: BlockType) { return ({ heading: "T", paragraph: "¶", image: "▧", button: "↗", divider: "—", spacer: "↕", columns: "▥", html: "<>" })[type]; }
