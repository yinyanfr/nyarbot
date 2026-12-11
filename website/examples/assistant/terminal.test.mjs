import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { openTerminalAssistant } from "./terminal-assistant.mjs";

const add = '/add {"id":"n1","topic":"观星","text":"观星活动在周六。"}';
test("integrated workflow adds, retrieves, answers, revises and forgets current evidence", async () => {
  const app = openTerminalAssistant();
  try {
    await app.handle(add);
    assert.equal((await app.handle("/find 观星"))[0].revision, 1);
    assert.match(await app.handle("观星活动什么时候举行？"), /周六.*@1/);
    const trace = await app.handle("/trace");
    assert.deepEqual(
      trace.map((span) => span.stage),
      ["turn", "retrieval", "model"],
    );
    assert.ok(trace.every((span) => span.status === "ok" && !("content" in span)));
    await assert.rejects(
      app.handle('/revise {"id":"n1","revision":2,"topic":"观星","text":"已取消"}'),
    );
    await app.handle('/revise {"id":"n1","revision":1,"topic":"观星","text":"观星活动已取消。"}');
    assert.match(await app.handle("观星"), /已取消.*@2/);
    await app.handle("/forget n1");
    assert.match(await app.handle("观星"), /没有找到/);
    assert.deepEqual(await app.handle("/list"), []);
    assert.equal((await app.handle("/evaluate")).passed, 3);
  } finally {
    app.close();
  }
});

test("live seam receives bounded evidence and history, but not approvals; failed answers are not committed", async () => {
  let fail = true;
  let calls = 0;
  const app = openTerminalAssistant({
    callModel: async (messages) => {
      calls++;
      assert.ok(JSON.stringify(messages).length <= 1_700);
      assert.equal(
        messages.some((item) => item.role === "tool"),
        false,
      );
      if (fail) throw new Error("fixture outage");
      assert.equal(
        messages.some((item) => item.role === "assistant"),
        calls === 3,
      );
      return { role: "assistant", content: "来自当前资料的回答" };
    },
  });
  try {
    await app.handle(add);
    await assert.rejects(app.handle("观星"));
    assert.ok((await app.handle("/trace")).some((span) => span.status === "error"));
    fail = false;
    await app.handle("观星");
    await app.handle("观星");
    await app.handle("/forget n1");
    await app.handle("观星");
    assert.equal(calls, 3); // 无资料不调用模型。
    await assert.rejects(app.handle("/approve invented wrong"));
  } finally {
    app.close();
  }
});

test("pending commands cannot interleave with an active answer", async () => {
  let release;
  const app = openTerminalAssistant({
    callModel: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
  });
  try {
    await app.handle(add);
    const pending = app.handle("观星");
    await assert.rejects(app.handle("/forget n1"), /正在运行/);
    release({ role: "assistant", content: "回答" });
    await pending;
  } finally {
    app.close();
  }
});

test("persistent integrated proposals require exact approval and do not resend unknown after restart", async () => {
  const directory = mkdtempSync(join(tmpdir(), "course-terminal-"));
  const memoryPath = join(directory, "memory.sqlite");
  const actionsPath = join(directory, "actions.sqlite");
  let sends = 0;
  const options = {
    memoryPath,
    actionsPath,
    send: async () => {
      sends++;
      throw new Error("receipt lost");
    },
  };
  let app = openTerminalAssistant(options);
  try {
    await app.handle(add);
    const proposal = await app.handle("/propose 观星活动已取消");
    await assert.rejects(app.handle(`/send ${proposal.id}`));
    await assert.rejects(app.handle(`/approve ${proposal.id} wrong`));
    await app.handle(`/approve ${proposal.id} ${proposal.digest}`);
    assert.equal((await app.handle(`/send ${proposal.id}`)).state, "unknown");
    app.close();
    app = openTerminalAssistant(options);
    assert.equal((await app.handle("/list")).length, 1);
    assert.equal((await app.handle(`/status ${proposal.id}`)).state, "unknown");
    await assert.rejects(app.handle(`/send ${proposal.id}`));
    assert.equal(sends, 1);
  } finally {
    app.close();
    unlinkSync(memoryPath);
    unlinkSync(actionsPath);
    rmdirSync(directory);
  }
});

test("terminal stdin works offline with absent credentials and a persistent dedicated workspace", () => {
  const directory = mkdtempSync(join(tmpdir(), "course-cli-"));
  const workspace = join(directory, "workspace");
  const run = (input, extra = []) =>
    spawnSync(
      process.execPath,
      [new URL("./terminal-run.mjs", import.meta.url).pathname, "--workspace", workspace, ...extra],
      { input, encoding: "utf8", env: { PATH: process.env.PATH } },
    );
  try {
    const first = run(`${add}\n观星\n/evaluate\n/quit\n`);
    assert.equal(first.status, 0, first.stderr);
    assert.match(first.stdout, /固定摘录：观星活动在周六/);
    assert.match(first.stdout, /"passed":3/);
    const second = run("/list\n/forget n1\n观星\n/quit\n");
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /"revision":1/);
    assert.match(second.stdout, /没有找到/);
    assert.notEqual(run("/quit\n", ["--bogus"]).status, 0);
  } finally {
    for (const file of [".course-assistant-v1", "course-memory.sqlite", "course-actions.sqlite"])
      unlinkSync(join(workspace, file));
    rmdirSync(workspace);
    rmdirSync(directory);
  }
});
