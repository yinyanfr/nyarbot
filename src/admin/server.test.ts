import assert from "node:assert/strict";
import { request } from "node:http";
import { mkdtemp, writeFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { startAdminServer } from "./server.js";
import { initDatabase, closeDatabase } from "../services/database.js";
import { getAdminLogs } from "./logs.js";

test("private management socket authenticates every call, restricts roles and drains tasks on shutdown", async () => {
  const root = await mkdtemp(join(tmpdir(), "nyar-admin-"));
  const socket = join(root, "a.sock");
  const key = "c".repeat(64);
  const previous = {
    socket: process.env.ADMIN_SOCKET_PATH,
    key: process.env.ADMIN_SOCKET_KEY_FILE,
    audit: process.env.ADMIN_AUDIT_PATH,
  };
  process.env.ADMIN_SOCKET_PATH = socket;
  process.env.ADMIN_SOCKET_KEY_FILE = join(root, "key");
  process.env.ADMIN_AUDIT_PATH = join(root, "audit.sqlite");
  await writeFile(join(root, "key"), key, { mode: 0o400 });
  initDatabase(":memory:");
  let paused = false;
  let clock = 10000;
  let backups = 0;
  let backupFails = false;
  const service = await startAdminServer(
    {
      setProactivePaused(value) {
        paused = value;
      },
      isProactivePaused: () => paused,
      backup: async () => {
        if (backupFails) throw new Error("private-provider-payload");
        backups++;
        return { completed: true };
      },
    },
    () => clock,
  );
  assert.ok(service);
  const call = (data: object, token = key, path = "/rpc") =>
    new Promise<{ status: number; data: unknown }>((resolve, reject) => {
      const req = request(
        { socketPath: socket, path, method: "POST", headers: { authorization: `Bearer ${token}` } },
        (res) => {
          const parts: Buffer[] = [];
          res.on("data", (part: Buffer) => parts.push(part));
          res.on("end", () =>
            resolve({ status: res.statusCode!, data: JSON.parse(Buffer.concat(parts).toString()) }),
          );
        },
      );
      req.on("error", reject);
      req.end(JSON.stringify(data));
    });
  try {
    assert.equal((await stat(socket)).mode & 0o777, 0o660);
    assert.equal((await call({}, "wrong")).status, 401);
    assert.equal((await call({}, key, "/shell")).status, 404);
    assert.equal((await call({ operation: "status", actor: "2" })).status, 403);
    assert.equal((await call({ operation: "login", data: {} })).status, 401);
    assert.equal((await call({ operation: "public-config" })).status, 200);
    for (const operation of ["status", "tables", "logs", "audit", "jobs"])
      assert.equal((await call({ operation, actor: "1" })).status, 200);
    assert.equal((await call({ operation: "browse", actor: "1", table: "users" })).status, 200);
    assert.equal((await call({ operation: "shell", actor: "1" })).status, 404);
    assert.equal(
      (
        await call({
          operation: "mutate",
          actor: "1",
          data: {
            table: "users",
            action: "create",
            data: { uid: "900", nickname: "后台测试", timezone: "Asia/Shanghai" },
            confirm: "确认",
          },
        })
      ).status,
      200,
    );
    assert.equal(
      (await call({ operation: "mutate", actor: "1", data: { table: "runtime_events" } })).status,
      400,
    );
    const task = async (action: string, extra: object = {}) => {
      clock += 2001;
      const result = await call({
        operation: "task",
        actor: "1",
        data: { action, confirm: "确认", ...extra },
      });
      assert.equal(result.status, 200);
      const jobs = await call({ operation: "jobs", actor: "1" });
      return (jobs.data as { id: string; action: string; status: string }[]).find(
        (job) => job.action === action,
      );
    };
    assert.equal((await task("pause"))?.status, "success");
    assert.ok(paused);
    assert.equal(
      (await call({ operation: "task", actor: "1", data: { action: "resume", confirm: "确认" } }))
        .status,
      409,
    );
    assert.equal((await task("resume"))?.status, "success");
    assert.ok(!paused);
    assert.equal((await task("backup"))?.status, "success");
    assert.equal(backups, 1);
    assert.equal((await task("diagnostics"))?.status, "success");
    assert.equal((await task("reset"))?.status, "success");
    assert.equal((await task("voice"))?.status, "failed");
    const indexJob = await task("index");
    assert.equal(indexJob?.status, "failed");
    const indexDetail = await call({ operation: "job", actor: "1", id: indexJob!.id });
    assert.match((indexDetail.data as { result: string }).result, /语义索引未启用/);
    assert.ok(getAdminLogs().some((line) => line.message.includes("语义索引未启用")));
    backupFails = true;
    const failedBackup = await task("backup");
    assert.equal(failedBackup?.status, "failed");
    const backupDetail = await call({ operation: "job", actor: "1", id: failedBackup!.id });
    assert.match((backupDetail.data as { result: string }).result, /内部服务错误/);
    assert.ok(!JSON.stringify(backupDetail.data).includes("private-provider-payload"));
    assert.ok(!JSON.stringify(getAdminLogs()).includes("private-provider-payload"));
    assert.equal((await task("diary-publish", { date: "2099-01-01" }))?.status, "failed");
    assert.equal((await task("diary-preview", { date: "2026-01-01" }))?.status, "success");
    assert.equal((await task("wordcloud", { date: "2026-01-01" }))?.status, "failed");
    const audit = (await call({ operation: "audit", actor: "1" })).data as {
      actor: string;
      result: string;
    }[];
    assert.ok(audit.some((row) => row.actor === "1" && row.result === "success"));
  } finally {
    await service.close();
    closeDatabase();
    for (const [name, value] of [
      ["ADMIN_SOCKET_PATH", previous.socket],
      ["ADMIN_SOCKET_KEY_FILE", previous.key],
      ["ADMIN_AUDIT_PATH", previous.audit],
    ] as const) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    await rm(root, { recursive: true, force: true });
  }
});
