import { useMailStore } from "../../stores/mailStore";

export function MessageList() {
  const messages = useMailStore((state) => state.messages);

  if (messages.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-icon">✉</div>
        <h3>Your inbox is ready</h3>
        <p>Connect a JMAP-compatible mail server to load your messages.</p>
        <span className="empty-caption">Your mail stays under your control.</span>
      </div>
    );
  }

  return (
    <div className="message-list" role="list" aria-label="Messages">
      {messages.map((message) => (
        <button
          className="message-row"
          key={message.id}
          onClick={() => useMailStore.getState().setSelectedEmail(message.id)}
        >
          <span className="message-sender">{message.from[0]?.name ?? message.from[0]?.email ?? "Unknown sender"}</span>
          <strong>{message.subject}</strong>
          <span>{message.preview ?? ""}</span>
        </button>
      ))}
    </div>
  );
}
