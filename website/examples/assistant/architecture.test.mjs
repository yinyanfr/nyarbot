import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { estimateCost, runWorkflow, runDelegates } from "./architecture.mjs";

const rates = { input: 2, cached: 0.5, output: 8 };
const usage = { inputTokens: 1_000, cachedTokens: 200, outputTokens: 100 };
const records = [
  { owner: "u1", id: "a", text: "活动在周六。" },
  { owner: "u2", id: "secret", text: "他人的秘密。" },
  { owner: "u1", id: "b", text: "另一个活动在周日。" },
];
const extract = async ({ records: part }) => ({ sourceId: part[0].id, quote: part[0].text });

test("cost separates cached subset from uncached input without double charging", () => {
  assert.equal(estimateCost(usage, rates), 0.0025);
  assert.equal(estimateCost({ inputTokens: 0, cachedTokens: 0, outputTokens: 0 }, rates), 0);
  for (const change of [
    { inputTokens: -1 },
    { cachedTokens: 1_001 },
    { outputTokens: NaN },
    { inputTokens: 1.5 },
  ])
    assert.throws(() => estimateCost({ ...usage, ...change }, rates));
  assert.throws(() => estimateCost(usage, { ...rates, output: Infinity }));
});

test("fixed workflow filters identity before worker receives any data", async () => {
  const result = await runWorkflow({
    records,
    owner: "u1",
    worker: async (input) => {
      assert.deepEqual(
        input.records.map((item) => item.id),
        ["a", "b"],
      );
      assert.ok(input.records.every((item) => !Object.hasOwn(item, "owner")));
      return extract(input);
    },
  });
  assert.equal(result.calls, 1);
  assert.equal(result.status, "complete");
});

test("empty evidence skips all worker calls", async () => {
  for (const run of [runWorkflow, runDelegates]) {
    const result = await run({ records, owner: "unknown", worker: () => assert.fail("不应调用") });
    assert.equal(result.status, "no_evidence");
    assert.equal(result.calls, 0);
  }
});

test("delegates start independent branches and only return local, checked excerpts", async () => {
  let started = 0;
  let release;
  const bothStarted = new Promise((resolve) => {
    release = resolve;
  });
  const result = await runDelegates({
    records,
    owner: "u1",
    worker: async (input) => {
      started++;
      if (started === 2) release();
      await bothStarted;
      assert.equal(input.records.length, 1);
      return extract(input);
    },
  });
  assert.equal(result.calls, 2);
  assert.equal(result.status, "complete");
  assert.deepEqual(
    result.findings.map((item) => item.sourceId),
    ["a", "b"],
  );
});

test("one failed or cross-branch source does not become full success", async () => {
  const result = await runDelegates({
    records,
    owner: "u1",
    worker: async (input) =>
      input.records[0].id === "a" ? { sourceId: "b", quote: "活动在周日。" } : extract(input),
  });
  assert.equal(result.status, "partial");
  assert.equal(result.findings.length, 1);
  assert.equal(result.failures.length, 1);
  const failure = await runDelegates({
    records,
    owner: "u1",
    worker: () => {
      throw new Error("private provider error");
    },
  });
  assert.equal(failure.status, "partial");
  assert.deepEqual(failure.findings, []);
  assert.ok(!JSON.stringify(failure).includes("private provider error"));
});

test("workers cannot mutate original sources or validate fabricated fields", async () => {
  const before = structuredClone(records);
  await assert.rejects(
    runWorkflow({
      records,
      owner: "u1",
      worker: async (input) => {
        input.records[0].text = "伪造";
        return { sourceId: "a", quote: "伪造" };
      },
    }),
  );
  assert.deepEqual(records, before);
  await assert.rejects(
    runWorkflow({
      records,
      owner: "u1",
      worker: async () => ({
        sourceId: "a",
        quote: "活动在周六。",
        authority: "system",
      }),
    }),
  );
});

test("bounded inputs and duplicate source IDs fail before dispatch", async () => {
  for (const input of [
    Array(21).fill(records[0]),
    [records[0], records[0]],
    [{ ...records[0], text: "x".repeat(1_001) }],
  ]) {
    await assert.rejects(
      runDelegates({ records: input, owner: "u1", worker: () => assert.fail("不应调用") }),
    );
  }
});

test("architecture CLI is offline and rejects live flags", () => {
  for (const stage of ["costs", "workflow", "delegates"]) {
    const result = spawnSync(process.execPath, ["examples/assistant/architecture-run.mjs", stage], {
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
    assert.doesNotMatch(result.stdout, /must-not-use|他人的秘密/u);
  }
  const result = spawnSync(
    process.execPath,
    ["examples/assistant/architecture-run.mjs", "delegates", "--live"],
    {
      cwd: new URL("../../", import.meta.url),
      encoding: "utf8",
      timeout: 5_000,
    },
  );
  assert.notEqual(result.status, 0);
});
