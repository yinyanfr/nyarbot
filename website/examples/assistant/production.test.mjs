import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { openActions, dispatchAction } from "./actions.mjs";
import { ReadFailure, retryRead } from "./reliability.mjs";
import { createTrace } from "./telemetry.mjs";
import {
  evaluationCases,
  scoreActivity,
  fixtureActivityAnswer,
  evaluateActivities,
  activityFormat,
  evaluationMessages,
} from "./evaluation.mjs";
import { createClient } from "./client.mjs";

const proposalInput = { target: "draft-board", text: "虚构通知" };
const permitted = { authorize: () => true };

test("approval binds actor, immutable contents, expiry and current authority", () => {
  let clock = 100;
  let authorized = true;
  const store = openActions(":memory:", { clock: () => clock, authorize: () => authorized });
  try {
    const scope = store.forOwner("u1");
    const item = scope.propose(proposalInput, 10);
    assert.throws(() => scope.claim(item.id));
    assert.throws(() => scope.approve(item.id, "wrong-digest"));
    assert.throws(() => store.forOwner("u2").approve(item.id, item.digest));
    scope.approve(item.id, item.digest);
    const changed = scope.propose({ ...proposalInput, text: "不同通知" }, 10);
    assert.notEqual(changed.digest, item.digest);
    assert.throws(() => scope.approve(changed.id, item.digest));
    authorized = false;
    assert.throws(() => scope.claim(item.id), /权限/u);
    authorized = true;
    clock = 110;
    assert.throws(() => scope.claim(item.id));
    assert.throws(() => scope.approve(changed.id, changed.digest));
  } finally {
    store.close();
  }
});

test("only one dispatcher can claim an approved action before awaiting send", async () => {
  const store = openActions(":memory:", permitted);
  try {
    const scope = store.forOwner("u1");
    const item = scope.propose(proposalInput);
    scope.approve(item.id, item.digest);
    let release;
    const waiting = new Promise((resolve) => {
      release = resolve;
    });
    let sends = 0;
    const first = dispatchAction(scope, item.id, async () => {
      sends++;
      await waiting;
      return { id: "receipt-1" };
    });
    await assert.rejects(dispatchAction(scope, item.id, () => assert.fail("不应重发")));
    release();
    assert.equal((await first).state, "succeeded");
    assert.equal(sends, 1);
    await assert.rejects(dispatchAction(scope, item.id, () => assert.fail("不应重发")));
  } finally {
    store.close();
  }
});

test("lost receipts become unknown and require trusted reconciliation, not automatic replay", async () => {
  const store = openActions(":memory:", permitted);
  try {
    const scope = store.forOwner("u1");
    const item = scope.propose(proposalInput);
    scope.approve(item.id, item.digest);
    const result = await dispatchAction(scope, item.id, async () => {
      throw new Error("secret-provider-body");
    });
    assert.equal(result.state, "unknown");
    assert.equal(result.receiptId, null);
    assert.ok(!JSON.stringify(result).includes("secret-provider-body"));
    await assert.rejects(dispatchAction(scope, item.id, () => assert.fail("不应重发")));
    assert.equal(scope.confirmDelivered(item.id, "verified-receipt").state, "succeeded");
    assert.throws(() => scope.confirmDelivered(item.id, "another-receipt"));
  } finally {
    store.close();
  }
});

test("persistent running state survives reopening and cannot be blindly retried after a crash", () => {
  const directory = mkdtempSync(join(tmpdir(), "cat-course-action-test-"));
  const path = join(directory, "actions.sqlite");
  let store = openActions(path, permitted);
  let other;
  try {
    let scope = store.forOwner("u1");
    const item = scope.propose(proposalInput);
    scope.approve(item.id, item.digest);
    scope.claim(item.id);
    other = openActions(path, permitted);
    assert.throws(() => other.forOwner("u1").claim(item.id));
    other.close();
    other = undefined;
    store.close();
    store = undefined;
    store = openActions(path, permitted);
    scope = store.forOwner("u1");
    assert.equal(scope.get(item.id).state, "running");
    assert.throws(() => scope.claim(item.id), /不能自动重发/u);
    assert.equal(scope.confirmDelivered(item.id, "externally-verified").state, "succeeded");
  } finally {
    if (other) other.close();
    if (store) store.close();
    unlinkSync(path);
    rmdirSync(directory);
  }
});

test("rejection, default-deny authority and action budget fail closed", () => {
  const store = openActions();
  try {
    const scope = store.forOwner("u1");
    const item = scope.propose(proposalInput);
    scope.approve(item.id, item.digest);
    assert.throws(() => scope.claim(item.id), /权限/u);
    assert.equal(scope.reject(item.id).state, "rejected");
    assert.throws(() => scope.approve(item.id, item.digest));
    assert.throws(() => scope.propose({ ...proposalInput, command: "exec" }));
    assert.throws(() => scope.propose({ ...proposalInput, target: "elsewhere" }));
    for (let index = 1; index < 100; index++) scope.propose(proposalInput);
    assert.throws(() => scope.propose(proposalInput), /预算/u);
  } finally {
    store.close();
  }
});

test("read retries have a bounded backoff and never retry permanent or unclassified failures", async () => {
  const waits = [];
  const result = await retryRead(
    async ({ attempt }) => {
      if (attempt < 3) throw new ReadFailure("transient");
      return 42;
    },
    {
      maxAttempts: 3,
      random: () => 0.5,
      wait: async (ms) => {
        waits.push(ms);
      },
    },
  );
  assert.deepEqual(result, { value: 42, attempts: 3 });
  assert.deepEqual(waits, [150, 250]);
  for (const failure of [new ReadFailure("permanent"), new Error("unclassified")]) {
    let calls = 0;
    await assert.rejects(
      retryRead(async () => {
        calls++;
        throw failure;
      }),
    );
    assert.equal(calls, 1);
  }
  let calls = 0;
  await assert.rejects(
    retryRead(
      async () => {
        calls++;
        throw new ReadFailure("transient");
      },
      { maxAttempts: 2, wait: async () => undefined },
    ),
  );
  assert.equal(calls, 2);
});

test("cancellation reaches read and wait, and prevents new attempts", async () => {
  const controller = new AbortController();
  let calls = 0;
  await assert.rejects(
    retryRead(
      async ({ signal }) => {
        assert.equal(signal, controller.signal);
        calls++;
        throw new ReadFailure("transient");
      },
      {
        signal: controller.signal,
        wait: async (_ms, _value, { signal }) => {
          assert.equal(signal, controller.signal);
          controller.abort();
          signal.throwIfAborted();
        },
      },
    ),
  );
  assert.equal(calls, 1);
  await assert.rejects(retryRead(() => assert.fail("不应执行"), { signal: controller.signal }));
});

test("evaluation fixture exposes an intentional negation error without leaking labels into the generator", async () => {
  const report = await evaluateActivities(async (input) => {
    assert.deepEqual(Object.keys(input).sort(), ["question", "sourceId", "text"]);
    return fixtureActivityAnswer(input);
  });
  assert.equal(report.total, 4);
  assert.equal(report.passed, 3);
  assert.equal(report.results.find((item) => !item.pass).id, "cancelled");
  const expected = evaluationCases[0].expected;
  assert.equal(scoreActivity(JSON.stringify(expected), expected).pass, true);
  assert.equal(scoreActivity("```json\n{}\n```", expected).reason, "invalid_json");
  assert.equal(
    scoreActivity(JSON.stringify({ ...expected, extra: true }), expected).reason,
    "invalid_shape",
  );
  assert.equal(
    (
      await evaluateActivities(async () => {
        throw new Error("private-input");
      })
    ).passed,
    0,
  );
});

test("evaluation adapter sends four independent schema requests without exposing reference labels", async () => {
  let calls = 0;
  const call = createClient({
    endpoint: "https://example.invalid/chat/completions",
    apiKey: "test-only",
    model: "fixture-model",
    fetchImpl: async (_url, options) => {
      calls++;
      const body = JSON.parse(options.body);
      assert.deepEqual(body.response_format, activityFormat);
      assert.equal(body.messages.length, 2);
      const input = JSON.parse(body.messages[1].content);
      assert.deepEqual(Object.keys(input).sort(), ["question", "sourceId", "text"]);
      return Response.json({
        choices: [
          {
            finish_reason: "stop",
            message: { role: "assistant", content: await fixtureActivityAnswer(input) },
          },
        ],
      });
    },
  });
  const report = await evaluateActivities(
    async (input) =>
      (await call(evaluationMessages(input), [], { responseFormat: activityFormat })).content,
  );
  assert.equal(calls, 4);
  assert.equal(report.passed, 3);
});

test("trace keeps correlated bounded metadata, drops content and does not invent missing usage", () => {
  let clock = 0;
  const trace = createTrace({ clock: () => clock });
  const root = trace.start("turn");
  const model = trace.start("model", root.spanId);
  clock = 20;
  model.end({
    inputTokens: 10,
    outputTokens: 2,
    prompt: "secret",
    apiKey: "secret",
    errorBody: "secret",
  });
  root.end({ status: "unknown" });
  const spans = trace.snapshot();
  assert.equal(spans[1].parentId, spans[0].spanId);
  assert.equal(spans[1].traceId, trace.traceId);
  assert.equal(spans[1].durationMs, 20);
  assert.ok(!Object.hasOwn(spans[0], "inputTokens"));
  assert.ok(!JSON.stringify(spans).includes("secret"));
  spans[0].stage = "mutated";
  assert.equal(trace.snapshot()[0].stage, "turn");
  assert.throws(() => root.end());
  assert.throws(() => trace.start("model", "unknown-parent"));
  for (let index = 2; index < 32; index++) trace.start("tool");
  assert.throws(() => trace.start("tool"), /预算/u);
});

test("production CLI defaults offline, exposes known fixture failure and rejects unsupported live modes", () => {
  for (const stage of ["reliability", "approvals", "evaluation", "trace"]) {
    const result = spawnSync(process.execPath, ["examples/assistant/production-run.mjs", stage], {
      cwd: new URL("../../", import.meta.url),
      encoding: "utf8",
      timeout: 5_000,
      env: {
        ...process.env,
        COURSE_ENDPOINT: "http://must-not-use",
        COURSE_API_KEY: "must-not-use",
      },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /离线练习/u);
    assert.doesNotMatch(
      result.stdout,
      /must-not-use|must-not-log|private-input|private-provider-error/u,
    );
    if (stage === "evaluation") assert.match(result.stdout, /"passed": 3/u);
    if (stage === "approvals") assert.match(result.stdout, /"sends": 1/u);
  }
  for (const stage of ["approvals", "trace"]) {
    const result = spawnSync(
      process.execPath,
      ["examples/assistant/production-run.mjs", stage, "--live"],
      {
        cwd: new URL("../../", import.meta.url),
        encoding: "utf8",
        timeout: 5_000,
      },
    );
    assert.notEqual(result.status, 0);
  }
});
