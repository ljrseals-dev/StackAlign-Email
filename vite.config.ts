import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./apps/web/src", import.meta.url)),
      "@domain": fileURLToPath(new URL("./packages/domain/src", import.meta.url)),
      "@sync": fileURLToPath(new URL("./packages/sync-engine/src", import.meta.url)),
      "@security": fileURLToPath(new URL("./packages/security/src", import.meta.url)),
      "@storage": fileURLToPath(new URL("./packages/storage/src", import.meta.url)),
      "@jmap": fileURLToPath(new URL("./packages/jmap-client/src", import.meta.url))
    }
  },
  server: { host: "127.0.0.1", port: 5173 },
  build: {
    manifest: true,
    rollupOptions: {
      input: { workspace: fileURLToPath(new URL("./index.html", import.meta.url)), mail: fileURLToPath(new URL("./mail.html", import.meta.url)), marketing: fileURLToPath(new URL("./marketing.html", import.meta.url)), marketingConsent: fileURLToPath(new URL("./marketing-consent.html", import.meta.url)), marketingCampaign: fileURLToPath(new URL("./marketing-campaign.html", import.meta.url)) },
      output: {
        manualChunks: { vendor: ["react", "react-dom"], crypto: ["openpgp"] }
      }
    },
    sourcemap: true,
    target: "es2022",
  }
});
