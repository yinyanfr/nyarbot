import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { createClient } from "./client.mjs";
import { mockFetch } from "./mock.mjs";
import { executeTool, runToolLoop, tools } from "./tools.mjs";

const toolCall = (args = '{"topic":"观星"}', name = "lookupNote", id = "call-1") => ({
  id,
  type: "function",
  function: { name, arguments: args },
});
const envelope = (message, finishReason = "stop") =>
  Response.json({ choices: [{ message, finish_reason: finishReason }] });
const client = (fetchImpl) =>
  createClient({
    endpoint: "https://example.invalid/chat/completions",
    apiKey: "test-only",
    model: "test-only",
    fetchImpl,
  });

test("single request serializes messages and keeps authorization out of the body", async () => {
  const call = client(async (url, options) => {
    assert.equal(url.href, "https://example.invalid/chat/completions");
    assert.equal(options.headers.Authorization, "Bearer test-only");
    assert.equal(options.redirect, "error");
    const body = JSON.parse(options.body);
    assert.deepEqual(body, { model: "test-only", messages: [{ role: "user", content: "你好" }] });
    assert.equal(options.signal.aborted, false);
    return envelope({ role: "assistant", content: "你好！" });
  });
  assert.equal((await call([{ role: "user", content: "你好" }])).content, "你好！");
});

test("offline loop feeds matched tool results into the next request", async () => {
  const requests = [];
  const call = client(async (url, options) => {
    requests.push(JSON.parse(options.body));
    return mockFetch(url, options);
  });
  const result = await runToolLoop(call);
  assert.equal(result.modelCalls, 2);
  assert.equal(result.toolCalls, 1);
  assert.match(result.text, /周六晚上/u);
  assert.equal(requests[0].messages.length, 2);
  assert.deepEqual(requests[0].tools, tools);
  assert.equal(JSON.stringify(requests[0]).includes("周六晚上"), false);
  const history = requests[1].messages;
  assert.equal(history[2].tool_calls[0].id, history[3].tool_call_id);
  assert.equal(history[3].role, "tool");
  assert.match(history[3].content, /note-1/u);
});

test("tool executor rejects malformed, additional and unknown input", () => {
  for (const args of [
    "{",
    "null",
    "[]",
    '{"topic":1}',
    '{"topic":""}',
    '{"topic":"  "}',
    '{"topic":"观星","userId":"someone-else"}',
    JSON.stringify({ topic: "x".repeat(81) }),
  ]) {
    assert.ok(executeTool(toolCall(args)).error, args);
  }
  assert.deepEqual(executeTool(toolCall("{}", "deleteFiles")), { error: "UNKNOWN_TOOL" });
  assert.deepEqual(executeTool(toolCall('{"topic":"不存在"}')), { matches: [] });
});

test("tool errors are returned with the same call ID and can be handled next step", async () => {
  let step = 0;
  const call = client(async (_url, options) => {
    step++;
    if (step === 1)
      return envelope({ role: "assistant", tool_calls: [toolCall("{")] }, "tool_calls");
    const history = JSON.parse(options.body).messages;
    assert.deepEqual(history.at(-1), {
      role: "tool",
      tool_call_id: "call-1",
      content: '{"error":"INVALID_JSON"}',
    });
    return envelope({ role: "assistant", content: "参数无效，无法完成查询。" });
  });
  assert.match((await runToolLoop(call)).text, /参数无效/u);
});

test("one response can request multiple tools, each gets its own result", async () => {
  let step = 0;
  const call = client(async (_url, options) => {
    if (step++ === 0)
      return envelope(
        {
          role: "assistant",
          tool_calls: [toolCall(), toolCall('{"topic":"烘焙"}', "lookupNote", "call-2")],
        },
        "tool_calls",
      );
    const results = JSON.parse(options.body).messages.filter((message) => message.role === "tool");
    assert.deepEqual(
      results.map((message) => message.tool_call_id),
      ["call-1", "call-2"],
    );
    return envelope({ role: "assistant", content: "已查到两条笔记。" });
  });
  assert.equal((await runToolLoop(call)).toolCalls, 2);
});

test("loop enforces tool and model request budgets without another request", async () => {
  for (const [budget, expected] of [
    [{ maxModelCalls: 1 }, /模型调用预算/u],
    [{ maxToolCalls: 0 }, /工具调用预算/u],
  ]) {
    let requests = 0;
    const call = client(async () => {
      requests++;
      return envelope({ role: "assistant", tool_calls: [toolCall()] }, "tool_calls");
    });
    await assert.rejects(runToolLoop(call, budget), expected);
    assert.equal(requests, 1);
  }
  await assert.rejects(runToolLoop(client(mockFetch), { maxModelCalls: 0 }), /有效整数/u);
});

test("repeated call IDs across responses stop rather than executing again", async () => {
  const call = client(async () =>
    envelope({ role: "assistant", tool_calls: [toolCall()] }, "tool_calls"),
  );
  await assert.rejects(runToolLoop(call), /ID 重复/u);
});

test("adapter fails closed on HTTP errors, truncated output and malformed calls", async () => {
  await assert.rejects(
    client(async () => new Response("secret", { status: 429 }))([]),
    /HTTP 429/u,
  );
  await assert.rejects(
    client(async () => {
      throw new Error("network");
    })([]),
    /network/u,
  );
  for (const response of [
    () => Response.json({}),
    () => envelope({ role: "assistant", content: "未完成" }, "length"),
    () => envelope({ role: "assistant", content: "" }),
    () => envelope({ role: "assistant", tool_calls: [toolCall(), toolCall()] }, "tool_calls"),
    () => envelope({ role: "assistant", tool_calls: [{ id: "bad" }] }, "tool_calls"),
  ]) {
    await assert.rejects(client(async () => response())([]));
  }
});

test("online configuration rejects unsafe endpoint shapes and missing credentials", () => {
  for (const endpoint of [
    "http://example.invalid/chat/completions",
    "https://user:pass@example.invalid",
    "https://example.invalid?key=secret",
    "https://example.invalid#fragment",
  ]) {
    assert.throws(() => createClient({ endpoint, apiKey: "test", model: "test" }), /HTTPS/u);
  }
  assert.throws(
    () =>
      createClient({
        endpoint: "https://example.invalid",
        apiKey: "",
        model: "test",
      }),
    /缺少/u,
  );
});

test("offline CLI ignores real-service environment and all checkpoints run without dependencies", () => {
  for (const stage of ["single", "chat", "prompt", "structured", "stream", "tools"]) {
    const result = spawnSync(process.execPath, ["examples/assistant/run.mjs", stage], {
      cwd: new URL("../../", import.meta.url),
      encoding: "utf8",
      timeout: 5_000,
      env: {
        ...process.env,
        COURSE_ENDPOINT: "http://invalid-endpoint-must-not-be-used",
        COURSE_API_KEY: "must-not-appear",
        COURSE_MODEL: "must-not-be-used",
      },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /离线练习/u);
    assert.doesNotMatch(result.stdout, /must-not/u);
    if (stage === "tools") {
      assert.match(result.stdout, /"modelCalls": 2/u);
      assert.match(result.stdout, /"toolCalls": 1/u);
    }
    if (stage === "chat") assert.match(result.stdout, /你叫小林/u);
    if (stage === "structured") assert.match(result.stdout, /"sourceId": "notice-1"/u);
    if (stage === "stream") assert.match(result.stdout, /生成完成/u);
  }
});

test("stream CLI cancellation does not report or commit completion", () => {
  const result = spawnSync(process.execPath, ["examples/assistant/run.mjs", "stream", "--cancel"], {
    cwd: new URL("../../", import.meta.url),
    encoding: "utf8",
    timeout: 5_000,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /生成已取消，成功历史仍为 0 条/u);
  assert.doesNotMatch(result.stdout, /生成完成/u);
});
