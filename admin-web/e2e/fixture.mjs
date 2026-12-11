import { createWebApp } from "../server/app.mjs";
const app = await createWebApp({
  databasePath: ":memory:",
  origin: "http://127.0.0.1:21911",
  // Test-only process, never copied into the runtime image.
  rpc: async (input) => {
    if (input.operation === "public-config") return { botUsername: "nyar_test_bot" };
    return {};
  },
});
await app.listen({ host: "127.0.0.1", port: 21911 });
process.once("SIGTERM", () => {
  void app.close();
});
