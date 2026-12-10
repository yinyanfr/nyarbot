// Run on the Linux Docker host, NOT inside the bot or execution container.
import { chmodSync } from "node:fs";
import { createCodeActBroker, runDocker } from "../services/codeact-broker.js";

const socketPath = process.env.CODEACT_SOCKET_PATH;
if (!socketPath?.startsWith("/"))
  throw new Error("Set CODEACT_SOCKET_PATH to an absolute Unix socket path");
// Clean up only containers labelled as ours, including leftovers after a broker crash.
const old = await runDocker(["ps", "-aq", "--filter", "label=nyarbot.codeact=true"]);
if (old.exitCode !== 0) throw new Error("Docker unavailable");
for (const id of old.stdout.trim().split(/\s+/).filter(Boolean)) {
  const removed = await runDocker(["rm", "-f", id]);
  if (removed.exitCode !== 0) throw new Error("Failed to clean up old sandboxes");
}
const broker = createCodeActBroker();
broker.server.listen(socketPath, () => chmodSync(socketPath, 0o660));
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => {
    broker.server.close();
    void broker.close().then(
      () => process.exit(0),
      () => process.exit(1),
    );
  });
}
