# Production security gaps

This skeleton is not production-ready. Before handling real mail, implement and
review at least:

1. A complete MIME parser with resource limits.
2. CSS property and value allowlisting; the current sanitizer strips inline styles.
3. A separate-origin email rendering document with enforced CSP.
4. A hardened remote-image proxy if remote image loading is offered.
5. Complete JMAP response schemas and capability discovery.
6. Correct authentication/session integration with the selected mail server.
7. Transactional outbox replay, idempotency and send ambiguity reconciliation.
8. Encryption key lifecycle, worker isolation and cache migration.
9. OpenPGP MIME interoperability and S/MIME certificate validation.
10. CSP reporting, dependency scanning, SBOM and signed release pipeline.
11. Browser support matrix, accessibility audit and performance measurements.
12. Independent security review and penetration testing.
