import tseslint from "typescript-eslint";
import eslintConfigPrettier from "eslint-config-prettier";

export default tseslint.config(
  {
    ignores: [
      "dist/",
      "website/dist/",
      "website/.astro/",
      "eslint.config.mjs",
      "admin-web/dist/",
      "admin-web/node_modules/",
      "admin-web/test-results/",
      "admin-web/playwright-report/",
    ],
  },
  tseslint.configs.recommended,
  tseslint.configs.stylistic,
  eslintConfigPrettier,
  {
    files: ["src/**/*.ts"],
    languageOptions: {
      parserOptions: {
        project: "./tsconfig.json",
      },
    },
  },
);
