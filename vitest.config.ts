import { defineConfig } from "vitest/config";
import { fileURLToPath, URL } from "node:url";
export default defineConfig({
  resolve: { alias: {
    "@domain": fileURLToPath(new URL("./packages/domain/src", import.meta.url)),
    "@storage": fileURLToPath(new URL("./packages/storage/src", import.meta.url)),
    "@security": fileURLToPath(new URL("./packages/security/src", import.meta.url))
  } },
  test: { environment: "node", exclude: ["**/node_modules/**", "**/dist/**", "tests/e2e/**"] }
});
