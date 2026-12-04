# Threat model (Marketing Studio and server)

| Threat | Mitigation | Verified by |
|---|---|---|
| CSRF on authenticated writes | HttpOnly + SameSite=Strict cookie, per-session CSRF token header, Origin check; bearer-token calls are not cookie-driven | `submission.test.ts` (missing token → 401, foreign origin → 403) |
| Credential guessing | scrypt hashes, 5 attempts per IP and per username per 15 min | test: sixth attempt → 429 |
| Bot sign-ups | hidden honeypot field (silently dropped), 10 sign-ups/hour/IP, explicit-consent check | test |
| Forged consent metadata | IP/UA taken from the connection, never from the body; proxy headers only with `TRUST_PROXY` | test with spoofed `x-forwarded-for` |
| Header injection | CR/LF rejected in subject, from-name, recipient | test |
| Forged webhooks | HMAC / shared-secret verification, constant-time compare, dedupe by event id | integrations tests |
| Forged unsubscribe links | HMAC-signed tokens | test |
| Consent-record integrity | records are append-only in the app, but IndexedDB is user-controlled: **not tamper-proof**; an auditable store needs server-side storage | not mitigated |
| Cross-origin API use | explicit origin allowlists | test |

Limits: rate limiter, sessions and CORS state are in-memory (single process). Terminate TLS in front of the server. The API token pasted into the workspace is held in memory only.
