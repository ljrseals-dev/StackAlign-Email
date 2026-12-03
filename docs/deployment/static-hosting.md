# Static hosting

Build with `pnpm build` and publish the contents of `dist/` to a static host.

The mail server must separately provide:
- JMAP session discovery and API endpoints.
- Appropriate CORS policy if cross-origin access is required.
- Authentication and session protections.
- CSP and other security headers for the deployed application origin.

Do not use wildcard credentialed CORS. Prefer same-origin hosting or a tightly
allowlisted application origin. Configure a production CSP at the hosting layer.
