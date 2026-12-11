import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "./client.mjs";
import { createStreamClient } from "./streaming.mjs";
import { CourseError, describeError, onlineConfig } from "./errors.mjs";
import { openMemory } from "./memory.mjs";
import { proposeMemory, confirmMemory, compactHistory } from "./growth.mjs";
import { mockFetch } from "./mock.mjs";
import { openTerminalAssistant } from "./terminal-assistant.mjs";
import { createFixtureMcp, connectFixtureMcp, runMcpAssistant } from "./connections.mjs";

const config = (fetchImpl) => ({
  endpoint: "https://example.invalid/responses",
  apiKey: "private-key",
  model: "fixture",
  protocol: "responses",
  fetchImpl,
});
const textItem = (text) => ({
  type: "message",
  role: "assistant",
  content: [{ type: "output_text", text }],
});
const completed = (output) => Response.json({ status: "completed", output });
const chatFixture = createClient({
  endpoint: "https://example.invalid/chat/completions",
  apiKey: "offline",
  model: "offline",
  fetchImpl: mockFetch,
});

test("Responses maps request, schema, calls and associated results without exposing credentials", async () => {
  let round = 0;
  const call = createClient(
    config(async (_url, options) => {
      const body = JSON.parse(options.body);
      assert.equal(body.store, false);
      assert.deepEqual(body.reasoning, { effort: "none" });
      assert.equal(body.max_output_tokens, 800);
      assert.equal(JSON.stringify(body).includes("private-key"), false);
      assert.equal(body.tools[0].name, "lookupNote");
      assert.equal(body.input[0].role, "developer");
      if (!round++)
        return completed([
          {
            type: "function_call",
            call_id: "c1",
            name: "lookupNote",
            arguments: '{"topic":"观星"}',
          },
        ]);
      assert.deepEqual(body.input.at(-1), {
        type: "function_call_output",
        call_id: "c1",
        output: "当前通知",
      });
      assert.equal(body.input.at(-2).call_id, "c1");
      return completed([textItem("活动已取消。")]);
    }),
  );
  const tools = [
    {
      type: "function",
      function: {
        name: "lookupNote",
        parameters: { type: "object", properties: {}, additionalProperties: false },
      },
    },
  ];
  const messages = [
    { role: "system", content: "按来源回答" },
    { role: "user", content: "观星" },
  ];
  const first = await call(messages, tools);
  const answer = await call(
    [...messages, first, { role: "tool", tool_call_id: "c1", content: "当前通知" }],
    tools,
  );
  assert.equal(answer.content, "活动已取消。");
  const structured = createClient(
    config(async (_url, options) => {
      assert.deepEqual(JSON.parse(options.body).text.format, {
        type: "json_schema",
        name: "x",
        strict: true,
        schema: { type: "object" },
      });
      return completed([textItem("{}")]);
    }),
  );
  await structured([], [], {
    responseFormat: {
      type: "json_schema",
      json_schema: { name: "x", strict: true, schema: { type: "object" } },
    },
  });
});

test("Responses refuses incomplete, malformed, refused and duplicate call output", async () => {
  for (const body of [
    { status: "incomplete", output: [textItem("半句")] },
    { status: "failed", output: [] },
    { status: "completed", output: [null] },
    { status: "completed", output: [{ ...textItem("未完成"), status: "in_progress" }] },
    {
      status: "completed",
      output: [
        { type: "message", role: "assistant", content: [{ type: "refusal", refusal: "no" }] },
      ],
    },
    {
      status: "completed",
      output: [
        { type: "function_call", call_id: "x", name: "f", arguments: "{}" },
        { type: "function_call", call_id: "x", name: "f", arguments: "{}" },
      ],
    },
    { status: "completed", output: [{ type: "web_search_call" }] },
  ])
    await assert.rejects(createClient(config(async () => Response.json(body)))([]));
  assert.throws(() => createClient({ ...config(() => undefined), protocol: "guess" }), /协议/);
  assert.equal(onlineConfig({}).protocol, "chat-completions");
});

function eventStream(events, size = 1) {
  const bytes = new TextEncoder().encode(
    events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
  );
  let offset = 0;
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (offset === bytes.length) return controller.close();
        controller.enqueue(bytes.slice(offset, offset + size));
        offset = Math.min(bytes.length, offset + size);
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

test("Responses SSE handles split Unicode, completion, truncation, cancellation and mismatched final text", async () => {
  const events = [
    { type: "response.created" },
    { type: "response.output_text.delta", delta: "你好" },
    { type: "response.completed", response: { status: "completed", output: [textItem("你好")] } },
  ];
  assert.equal(
    await createStreamClient(config(async () => eventStream(events)))([], () => undefined),
    "你好",
  );
  for (const invalid of [
    events.slice(0, 2),
    [events[1], { type: "response.incomplete" }],
    [events[1], { ...events[2], response: { status: "completed", output: [textItem("不一致")] } }],
  ]) {
    await assert.rejects(
      createStreamClient(config(async () => eventStream(invalid)))([], () => undefined),
    );
  }
  const controller = new AbortController();
  await assert.rejects(
    createStreamClient(config(async () => eventStream(events)))([], () => controller.abort(), {
      signal: controller.signal,
    }),
    { name: "AbortError" },
  );
});

test("safe diagnostics distinguish failures without echoing service secrets", async () => {
  for (const [status, code] of [
    [401, "AUTH"],
    [403, "AUTH"],
    [429, "RATE_LIMIT"],
    [500, "HTTP"],
  ]) {
    try {
      await createClient(config(async () => new Response("private-body", { status })))([]);
      assert.fail();
    } catch (error) {
      assert.match(describeError(error), new RegExp(code));
      assert.doesNotMatch(describeError(error), /private/);
    }
  }
  assert.match(describeError(new DOMException("secret", "TimeoutError")), /TIMEOUT/);
  assert.match(describeError(new CourseError("CONFIG", "secret")), /CONFIG/);
  assert.doesNotMatch(describeError(new Error("secret")), /secret/);
});

test("memory candidate needs operator confirmation and revision conflicts preserve current facts", async () => {
  const store = openMemory();
  try {
    const scope = store.forOwner("learner");
    const candidate = await proposeMemory(chatFixture, { id: "s1", text: "我喜欢观星。" });
    assert.equal(scope.list().length, 0);
    assert.throws(() => confirmMemory(scope, candidate, { id: "hobby", confirmed: false }));
    confirmMemory(scope, candidate, { id: "hobby", confirmed: true });
    const changed = {
      ...candidate,
      sourceId: "s2",
      sourceText: "我不再喜欢观星",
      value: "不再喜欢观星",
      quote: "我不再喜欢观星",
    };
    confirmMemory(scope, changed, { id: "hobby", confirmed: true, expectedRevision: 1 });
    assert.throws(() =>
      confirmMemory(
        scope,
        { ...candidate, sourceId: "s3" },
        { id: "hobby", confirmed: true, expectedRevision: 1 },
      ),
    );
    assert.equal(scope.list()[0].value, "不再喜欢观星");
    scope.forget("hobby");
    assert.deepEqual(scope.list(), []);
  } finally {
    store.close();
  }
});

test("summary generation preserves raw history when model fails or returns incomplete data", async () => {
  const turns = [
    [
      { role: "user", content: "活动取消" },
      { role: "assistant", content: "等待新通知" },
    ],
  ];
  const original = structuredClone(turns);
  for (const call of [
    async () => {
      throw new Error("offline");
    },
    async () => ({ role: "assistant", content: "" }),
  ])
    await assert.rejects(compactHistory(call, turns));
  assert.deepEqual(turns, original);
  assert.equal((await compactHistory(chatFixture, turns)).coveredTurns, 1);
});

test("Agent reads current SQLite, respects confirmation, and cannot execute approval commands", async () => {
  const app = openTerminalAssistant({ mode: "agent" });
  try {
    await app.handle('/add {"id":"n1","topic":"观星","text":"观星活动已取消。"}');
    assert.match(await app.handle("观星"), /取消/);
    await app.handle("/forget n1");
    assert.match(await app.handle("观星"), /没有找到/);
    await app.handle("/remember 我喜欢观星。");
    assert.deepEqual(await app.handle("/list"), []);
    await app.handle("/confirm hobby");
    assert.equal((await app.handle("/list")).length, 1);
    await assert.rejects(app.handle("/approve forged digest"));
  } finally {
    app.close();
  }
});

test("MCP discovery maps to model tools and results retain the model call ID", async () => {
  const client = await connectFixtureMcp(createFixtureMcp("learner-1"));
  const result = await runMcpAssistant(async (messages, tools) => {
    assert.equal(tools[0].function.name, "read_notice");
    const output = messages.findLast((message) => message.role === "tool");
    if (!output)
      return {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "model-c1",
            type: "function",
            function: { name: "read_notice", arguments: '{"id":"sky"}' },
          },
        ],
      };
    assert.equal(output.tool_call_id, "model-c1");
    return { role: "assistant", content: JSON.parse(output.content).text };
  }, client);
  assert.equal(result.modelCalls, 2);
  assert.match(result.text, /周六/);
});

test("semantic and keyword paths share current SQLite and invalidate changed or deleted records", async () => {
  const encoded = [];
  const embed = Object.assign(
    async (texts) => {
      encoded.push(...texts);
      return texts.map(() => [1, 0]);
    },
    { modelId: "fixture-space" },
  );
  const app = openTerminalAssistant({ embed });
  try {
    await app.handle('/add {"id":"sky","topic":"观星","text":"观星原定周六"}');
    assert.equal((await app.handle("/find 周末"))[0].value, "观星原定周六");
    await app.handle('/revise {"id":"sky","revision":1,"topic":"观星","text":"观星已取消"}');
    assert.equal((await app.handle("/find 周末"))[0].value, "观星已取消");
    assert.ok(encoded.includes("观星已取消"));
    await app.handle("/forget sky");
    assert.deepEqual(await app.handle("/find 周末"), []);
    assert.match(await app.handle("周末"), /没有找到/);
  } finally {
    app.close();
  }
});

test("failed integrated summary preserves conversation for the next answer", async () => {
  let last;
  const app = openTerminalAssistant({
    callModel: async (messages) => {
      if (messages[0].content.startsWith("将给定旧对话")) throw new Error("summary failed");
      last = messages;
      return { role: "assistant", content: "依据当前资料" };
    },
  });
  try {
    await app.handle('/add {"id":"sky","topic":"观星","text":"观星待定"}');
    await app.handle("观星");
    await assert.rejects(app.handle("/compact"));
    await app.handle("观星");
    assert.ok(
      last.some((message) => message.role === "assistant" && message.content === "依据当前资料"),
    );
  } finally {
    app.close();
  }
});
