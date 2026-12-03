import React from "react";
import ReactDOM from "react-dom/client";
import { ConsentCaptureForm } from "../../../packages/audience-manager/src/ConsentCaptureForm";
import "./consent-demo.css";

const consentText = "I agree to receive StackAlign product news and educational email. I can unsubscribe at any time.";
const context = {
  // Demo-only fixture values. Production must inject IP from the trusted request boundary.
  ip: "203.0.113.42",
  userAgent: navigator.userAgent,
  source: "marketing-opt-in-demo",
  jurisdiction: "GDPR" as const
};

ReactDOM.createRoot(document.getElementById("consent-root")!).render(
  <React.StrictMode><main className="consent-demo"><a href="/marketing.html">← Back to Page Editor</a><span className="eyebrow">StackAlign AUDIENCE</span><h1>Join the StackAlign list</h1><p>Example opt-in form used to verify auditable consent capture.</p><ConsentCaptureForm consentText={consentText} context={context} /></main></React.StrictMode>
);
