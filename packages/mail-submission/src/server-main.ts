/*
 * StackAlign server: serves the built workspace, handles operator sign-in, public opt-ins, and SMTP submission.
 *   pnpm build
 *   SMTP_URL=smtps://user:pass@smtp.example.com FROM_ADDRESS=news@example.com API_TOKEN=<24+ chars> UNSUBSCRIBE_SECRET=<24+ chars> \
 *   PUBLIC_BASE_URL=https://mail.example.com ADMIN_USER=admin ADMIN_PASSWORD_HASH='scrypt$...' TRUST_PROXY=1 STATIC_DIR=dist \
 *   node --import tsx packages/mail-submission/src/server-main.ts
 * Generate a hash: node --import tsx -e "import('./packages/mail-submission/src/auth.ts').then(async m=>console.log(await m.hashPassword(process.argv[1])))" 'long passphrase'
 * Terminate TLS in front of this process. State is in memory: restarting loses sessions, unsubscribes and unimported sign-ups.
 */
import { resolve } from "node:path";
import { SubmissionService } from "./service";
import { FileSubmissionStore } from "./file-store";
const need = (k: string) => { const v = process.env[k]; if (!v) throw new Error(`${k} is required`); return v; };
const service = new SubmissionService({
  smtp: { url: need("SMTP_URL") } as never, fromAddress: need("FROM_ADDRESS"), apiToken: need("API_TOKEN"), unsubscribeSecret: need("UNSUBSCRIBE_SECRET"), publicBaseUrl: need("PUBLIC_BASE_URL"),
  users: [{ username: need("ADMIN_USER"), passwordHash: need("ADMIN_PASSWORD_HASH") }],
  store: new FileSubmissionStore(resolve(process.env.STATE_FILE ?? "stackalign-server-state.json")),
  trustProxy: process.env.TRUST_PROXY === "1",
  publicOptInOrigins: (process.env.PUBLIC_OPTIN_ORIGINS ?? "").split(",").filter(Boolean),
  staticDir: process.env.STATIC_DIR ? resolve(process.env.STATIC_DIR) : undefined
});
const port = Number(process.env.PORT ?? 8787);
service.createServer().listen(port, () => console.log(`StackAlign server listening on :${port}`));
