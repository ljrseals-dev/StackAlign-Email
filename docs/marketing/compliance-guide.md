# Compliance
- **Consent:** every opt-in stores a ConsentRecord (exact text, timestamp, IP, user agent, source). Public sign-ups capture IP and user agent on the server; client-supplied values are ignored, and `X-Forwarded-For` is trusted only with `TRUST_PROXY=1`.
- **Gate:** `AudienceManager.canSend()` must pass before a campaign leaves "scheduled": consent, suppression, authenticated sender, List-Unsubscribe, and the sender's name and physical address.
- **Unsubscribe:** signed one-click links (RFC 8058). The workspace imports them on **Send queued now** and withdraws consent. Unsubscribes are stored in the server's state file; keep it backed up.
- **Opens** are never a metric, trigger or condition.
- This is engineering guidance, not legal advice.
