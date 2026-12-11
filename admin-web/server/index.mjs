import { createWebApp, socketRpc } from "./app.mjs";

const app = await createWebApp({
  rpc: socketRpc(
    process.env.ADMIN_SOCKET_PATH ?? "/run/nyarbot-admin/admin.sock",
    process.env.ADMIN_SOCKET_KEY_FILE ?? "/run/nyarbot-admin/key",
  ),
  databasePath: process.env.WEB_DATABASE_PATH ?? "/app/data/web.sqlite",
  origin: process.env.WEB_ORIGIN ?? "https://nyar.yinyan.fr",
});
await app.listen({
  host: process.env.WEB_HOST ?? "0.0.0.0",
  port: Number(process.env.PORT ?? 3000),
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => {
    void app.close().catch(() => {
      process.exitCode = 1;
    });
  });
