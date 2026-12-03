import { useEffect } from "react";
import { Inbox, Search, Settings, ShieldCheck, Wifi, WifiOff } from "lucide-react";
import { useMailStore } from "../stores/mailStore";
import { MessageList } from "../features/mail/MessageList";
import { MessageViewer } from "../features/mail/MessageViewer";
import { ComposeButton } from "../features/compose/ComposeButton";

export function App() {
  const status = useMailStore((state) => state.connectionStatus);
  const messageCount = useMailStore((state) => state.messages.length);

  useEffect(() => {
    const seedForE2E = (event: Event) => {
      const messages = (event as CustomEvent<import("@domain/models").Email[]>).detail;
      if (Array.isArray(messages)) useMailStore.getState().setMessages(messages);
    };
    if (import.meta.env.DEV) window.addEventListener("stackalign:test-seed-messages", seedForE2E);
    const update = () => useMailStore.getState().setConnectionStatus(
      navigator.onLine ? "degraded" : "offline"
    );
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("stackalign:test-seed-messages", seedForE2E);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  return (
    <main className="app-shell">
      <aside className="rail" aria-label="Primary navigation">
        <div className="brand-mark">A</div>
        <button className="rail-button active" aria-label="Inbox"><Inbox /></button>
        <button className="rail-button" aria-label="Search"><Search /></button>
        <button className="rail-button" aria-label="Settings"><Settings /></button>
        <div className="rail-spacer" />
        <div className="security-mark" title="Security controls active"><ShieldCheck /></div>
      </aside>

      <section className="folder-pane">
        <header className="pane-header">
          <div>
            <div className="eyebrow">WORKSPACE</div>
            <h1>Mail</h1>
          </div>
          <span className={`connection ${status}`}>
            {status === "offline" ? <WifiOff size={14} /> : <Wifi size={14} />}
            {status === "offline" ? "Offline" : status === "online" ? "Connected" : "Not synced"}
          </span>
        </header>
        <div className="account-card">
          <div className="avatar">A</div>
          <div className="account-copy">
            <strong>Account not connected</strong>
            <span>Connect a JMAP server to begin</span>
          </div>
          <span className="status-dot" />
        </div>
        <nav className="folder-nav" aria-label="Mail folders">
          <button className="folder-link selected"><Inbox size={17} /> Inbox <span>0</span></button>
          <button className="folder-link">Sent <span>—</span></button>
          <button className="folder-link">Drafts <span>—</span></button>
          <button className="folder-link">Snoozed <span>—</span></button>
          <button className="folder-link">Archive <span>—</span></button>
          <button className="folder-link">Trash <span>—</span></button>
        </nav>
        <div className="folder-footer">
          <div className="privacy-note"><ShieldCheck size={15} /> Remote images blocked by default</div>
        </div>
      </section>

      <section className="message-pane">
        <header className="list-header">
          <div>
            <div className="eyebrow">YOUR MAIL</div>
            <h2>Inbox <span className="count">{messageCount}</span></h2>
          </div>
          <button className="icon-button" aria-label="Search messages"><Search /></button>
        </header>
        <MessageList />
      </section>

      <section className="viewer-pane">
        <MessageViewer />
      </section>

      <ComposeButton />
    </main>
  );
}
