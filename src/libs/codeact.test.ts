import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCodeActSession } from "./codeact.js";
import { createCodeActBroker } from "../services/codeact-broker.js";

test("client reuses only its own session, bounds calls, and destroys through the Unix socket", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "codeact-"));
  const socket = join(directory, "b.sock");
  const calls: string[][] = [];
  const broker = createCodeActBroker(async (args) => {
    calls.push(args);
    return {
      exitCode: 0,
      stdout: args[0] === "inspect" ? "true" : "42",
      stderr: "",
      truncated: false,
    };
  });
  await new Promise<void>((resolve) => broker.server.listen(socket, resolve));
  t.after(async () => {
    await broker.close();
    await new Promise<void>((resolve) => broker.server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  const client = createCodeActSession(socket);
  const path = await client.importFile(Buffer.alloc(20 * 1024 * 1024));
  assert.match(path, /^\/work\/attachment-/);
  await assert.rejects(client.importFile(Buffer.alloc(20 * 1024 * 1024 + 1)), /20 MiB/);
  for (let i = 0; i < 16; i++) assert.equal((await client.execute("echo 42")).stdout, "42");
  await assert.rejects(client.execute("echo extra"), /最多/);
  assert.equal(calls.filter((args) => args[0] === "run").length, 1);
  assert.ok(calls.some((args) => args.includes("/opt/python/bin/python")));
  await client.close();
  assert.equal(calls.filter((args) => args[0] === "rm").length, 1);
  await assert.rejects(client.execute("echo extra"), /关闭/);
});

test("client fails closed when unconfigured or cancelled", async () => {
  const controller = new AbortController();
  controller.abort(new Error("cancelled"));
  await assert.rejects(
    createCodeActSession("/nonexistent/codeact.sock").execute("echo 42", controller.signal),
    /cancelled/,
  );
  await assert.rejects(createCodeActSession("").execute("echo 42"), /未配置/);
  await assert.rejects(
    createCodeActSession("/nonexistent/codeact.sock").execute("echo 42"),
    /ENOENT/,
  );
});
