import assert from "node:assert/strict";
import { test } from "node:test";
import { generateText, type LanguageModel } from "ai";
import { prepareReplyMessages, REPLY_COMPRESSION_FAILURE } from "./reply-compression.js";

const model = { modelId: "compression-test", provider: "test" } as unknown as LanguageModel;
const pending = Array.from({ length: 20 }, (_, index) => `原始消息${index}`);

function setup(outputs: unknown[]) {
  const calls: Parameters<typeof generateText>[0][] = [];
  const options = {
    model,
    botRules: "\n已批准的人设补充",
    generateText: (async (call: Parameters<typeof generateText>[0]) => {
      calls.push(call);
      const output = outputs.shift();
      if (output instanceof Error) throw output;
      return { output, finishReason: "stop", usage: {}, providerMetadata: undefined };
    }) as typeof generateText,
  };
  return { calls, options };
}

test("zero through five messages bypass compression unchanged, including paragraphs", async () => {
  const { calls, options } = setup([]);
  for (let count = 0; count <= 5; count++) {
    const messages = Array.from({ length: count }, () => "保留\n原分段");
    assert.equal(await prepareReplyMessages(messages, options), messages);
  }
  assert.equal(calls.length, 0);
});

test("six and twenty messages compress once with full queue, persona, rules and no tools", async () => {
  for (const count of [6, 20]) {
    const messages = pending.slice(0, count);
    const { calls, options } = setup([{ messages: ["充电确实麻烦喵，轮换电池倒是省心。"] }]);
    assert.deepEqual(await prepareReplyMessages(messages, options), [
      "充电确实麻烦喵，轮换电池倒是省心。",
    ]);
    assert.equal(calls.length, 1);
    const call = calls[0]!;
    assert.ok(String(call.prompt).includes(JSON.stringify(messages)));
    assert.match(String(call.system), /猫娘.*亲切/u);
    assert.match(String(call.system), /已批准的人设补充/u);
    assert.match(String(call.system), /不新增事实/u);
    assert.equal(call.tools, undefined);
    assert.equal(call.maxRetries, 0);
  }
});

test("invalid count, blank, oversized and all newline types get one corrective attempt", async () => {
  const invalid = [
    [],
    Array.from({ length: 6 }, () => "太多了"),
    [""],
    ["   "],
    ["猫".repeat(3001)],
    ...["\n", "\r", "\r\n", "\v", "\f", "\u0085", "\u2028", "\u2029"].map((newline) => [
      `${newline}不能换行`,
    ]),
  ];
  for (const messages of invalid) {
    const { calls, options } = setup([{ messages }, { messages: ["整理好了喵"] }]);
    assert.deepEqual(await prepareReplyMessages(pending, options), ["整理好了喵"]);
    assert.equal(calls.length, 2);
    assert.match(String(calls[1]!.prompt), /上一次压缩未通过校验/u);
  }
});

test("five valid single-paragraph compressed messages are accepted", async () => {
  const messages = ["一喵", "二喵", "三喵", "四喵", "五喵"];
  const { options } = setup([{ messages }]);
  assert.deepEqual(await prepareReplyMessages(pending, options), messages);
});

test("single-line fenced code and block math require correction after HTML formatting", async () => {
  for (const text of [
    "结论是这个公式：$$x=1$$接着代入就行喵。",
    "结论是这个公式：\\[x=1\\]接着代入就行喵。",
    "可以这样写：```x=1```然后运行喵。",
  ]) {
    const { calls, options } = setup([
      { messages: [text] },
      { messages: ["结论是 `x=1`，接着代入就行喵。"] },
    ]);
    assert.deepEqual(await prepareReplyMessages(pending, options), [
      "结论是 `x=1`，接着代入就行喵。",
    ]);
    assert.equal(calls.length, 2);
    assert.match(String(calls[1]!.prompt), /禁止三反引号代码块/u);
  }
});

test("inline math and literal block markup remain valid single-paragraph text", async () => {
  const messages = ["结论是 $x=1$，也可写成 \\(x=1\\) 喵。", "原文标记是 <pre>，不是代码块喵。"];
  const { calls, options } = setup([{ messages }]);
  assert.deepEqual(await prepareReplyMessages(pending, options), messages);
  assert.equal(calls.length, 1);
});

test("repeated rendered blocks return only the bounded failure notice", async () => {
  const { calls, options } = setup([
    { messages: ["公式 $$x=1$$ 喵"] },
    { messages: ["代码 ```x=1``` 喵"] },
  ]);
  assert.deepEqual(await prepareReplyMessages(pending, options), [REPLY_COMPRESSION_FAILURE]);
  assert.equal(calls.length, 2);
});

test("repeated invalid output or network errors never leak the original queue", async () => {
  for (const outputs of [
    [{ messages: ["不行\n换行"] }, { messages: ["仍然\n换行"] }],
    [new Error("network"), new Error("network")],
  ]) {
    const { calls, options } = setup(outputs);
    assert.deepEqual(await prepareReplyMessages(pending, options), [REPLY_COMPRESSION_FAILURE]);
    assert.equal(calls.length, 2);
  }
});

test("parent cancellation during compression propagates without retry or fallback", async () => {
  const controller = new AbortController();
  const { calls, options } = setup([]);
  options.generateText = (async () => {
    controller.abort(new Error("turn cancelled"));
    throw controller.signal.reason;
  }) as typeof generateText;
  await assert.rejects(
    prepareReplyMessages(pending, { ...options, signal: controller.signal }),
    /turn cancelled/u,
  );
  assert.equal(calls.length, 0);
});
