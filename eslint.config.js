import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["dist/**", "node_modules/**", "src/panel/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Script de carga k6: __ENV e global do runtime k6, nao do Node.
    files: ["tests/**/*.k6.js"],
    languageOptions: { globals: { __ENV: "readonly" } },
  },
  {
    files: ["src/**/*.ts", "tests/**/*.ts"],
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_" }],
      "no-console": ["warn", { allow: ["info", "warn", "error"] }],
    },
  },
);
