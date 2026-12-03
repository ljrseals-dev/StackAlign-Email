# Contributing

1. Open an issue describing the problem or proposed change.
2. Keep domain logic independent of UI and protocol code.
3. Add tests for behavioral changes, especially security boundaries.
4. Run `pnpm check`.
5. Never include real credentials, private keys, or personal mail fixtures.
6. Do not weaken sanitizer, CSP, permission, or authentication controls to make a
   test pass.
7. Document unverified behavior explicitly.

Security vulnerabilities must be reported privately using the repository's
configured security advisory process.
