import { useMailStore } from "../../stores/mailStore";
import { EmailHtmlFrame } from "./EmailHtmlFrame";

export function MessageViewer() {
  const selectedId = useMailStore((state) => state.selectedEmailId);
  const message = useMailStore((state) => state.messages.find((item) => item.id === selectedId));

  if (!message) {
    return (
      <div className="viewer-empty">
        <div className="viewer-art">A</div>
        <h2>Thoughtful communication, securely delivered.</h2>
        <p>Select a message to read it here. StackAlign blocks remote content and isolates email HTML.</p>
      </div>
    );
  }

  return (
    <article className="message-detail">
      <div className="eyebrow">MESSAGE</div>
      <h2>{message.subject}</h2>
      <p className="message-meta">{message.from[0]?.email}</p>
      {message.htmlBody ? <EmailHtmlFrame html={message.htmlBody} /> : <p>{message.preview}</p>}
    </article>
  );
}
