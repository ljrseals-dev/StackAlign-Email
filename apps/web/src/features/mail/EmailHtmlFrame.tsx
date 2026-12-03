import { useMemo } from "react";
import { sanitizeEmailHtml } from "@security/sanitizer";

const EMAIL_CSP = [
  "default-src 'none'",
  "script-src 'none'",
  "style-src 'none'",
  "img-src 'none'",
  "font-src 'none'",
  "connect-src 'none'",
  "media-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'"
].join("; ");

/** Email markup is sanitized, CSP-restricted, and isolated in a sandboxed iframe. */
export function EmailHtmlFrame({ html }: { html: string }) {
  const srcDoc = useMemo(() => {
    const safeHtml = sanitizeEmailHtml(html);
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${EMAIL_CSP}"></head><body>${safeHtml}</body></html>`;
  }, [html]);

  return (
    <div className="email-frame-wrap">
      <div className="remote-banner">Remote images are blocked for your privacy.</div>
      <iframe
        title="Email message content"
        sandbox=""
        referrerPolicy="no-referrer"
        srcDoc={srcDoc}
        className="email-frame"
      />
    </div>
  );
}
