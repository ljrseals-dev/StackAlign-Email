import { useState } from "react";
import { PenSquare, X } from "lucide-react";

export function ComposeButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="compose-fab" onClick={() => setOpen(true)}>
        <PenSquare size={18} /> Compose
      </button>
      {open && (
        <div className="compose-scrim" role="presentation" onMouseDown={() => setOpen(false)}>
          <section className="compose-window" role="dialog" aria-modal="true" aria-labelledby="compose-title" onMouseDown={(e) => e.stopPropagation()}>
            <header><h2 id="compose-title">New message</h2><button className="icon-button" onClick={() => setOpen(false)} aria-label="Close composer"><X /></button></header>
            <label>To<input type="email" placeholder="recipient@example.com" /></label>
            <label>Subject<input placeholder="Subject" /></label>
            <label>Message<textarea rows={9} placeholder="Write your message…" /></label>
            <footer><span>Draft persistence and sending are not yet wired.</span><button disabled>Send</button></footer>
          </section>
        </div>
      )}
    </>
  );
}
