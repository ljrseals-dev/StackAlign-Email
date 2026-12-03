import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser, ...globals.es2022 } },
    rules: {
      "@typescript-eslint/no-explicit-any": "warn",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }]
    }
  },
  { files: ["scripts/**", "**/*.mjs", "tests/**", "**/tests/**", "*.config.*", "packages/security/src/headers.ts"], languageOptions: { globals: { ...globals.node } }, rules: { "@typescript-eslint/no-explicit-any": "off", "no-control-regex": "off" } }
);
