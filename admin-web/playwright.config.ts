import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  use: { baseURL: "http://127.0.0.1:21911", browserName: "chromium" },
  webServer: {
    command: "node e2e/fixture.mjs",
    url: "http://127.0.0.1:21911/healthz",
    reuseExistingServer: false,
  },
});
