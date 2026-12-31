import assert from "node:assert/strict";
import test from "node:test";
import type {
  RuntimeEventRecord,
  RuntimeGroupStateDoc,
  RuntimeTurnRecord,
} from "../services/persistence.js";
import {
  createGroupRuntime,
  type GroupRuntimeDependencies,
  type IngestMessageInput,
} from "./group-runtime.js";

const flush = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
};

function deferred<T = void>(): {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
} {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

interface FakeTimer {
  id: number;
  due: number;
  callback: () => void;
  cancelled: boolean;
  unref(): void;
}

function createHarness(
  overrides: Partial<GroupRuntimeDependencies> = {},
  configOverrides: Partial<GroupRuntimeDependencies["config"]> = {},
) {
  let now = 1_000;
  let nextTimerId = 1;
  const timers: FakeTimer[] = [];
  const microtasks: (() => void)[] = [];
  const events: RuntimeEventRecord[] = [];
  const advanced: { event: RuntimeEventRecord; messageId: number }[] = [];
  const turns: RuntimeTurnRecord[] = [];
  const commits: Parameters<GroupRuntimeDependencies["commitRuntimeCompaction"]>[] = [];
  const logs: { level: string; data: object; message: string }[] = [];
  let runtimeState: RuntimeGroupStateDoc = {
    summary: "",
    summaryCursorTs: 0,
    updatedAt: 0,
  };
  let recentEvents: RuntimeEventRecord[] = [];
  let recentTurns: RuntimeTurnRecord[] = [];

  const config = {
    botUsername: "test_bot",
    tgGroupId: "-100",
    runtimeDuplicateTextWindowMs: 100,
    runtimeHotChatThreshold: 3,
    runtimeInitialDelayMs: 20,
    runtimeMaxContextEstTokens: 100,
    runtimeMaxDelayMs: 50,
    runtimeMaxRecentEvents: 4,
    runtimeMediaFloodCooldownMs: 200,
    runtimeMediaFloodThreshold: 2,
    runtimeMediaFloodWindowMs: 100,
    runtimeQuietDurationMs: 80,
    runtimeQuietWindowMs: 40,
    runtimeRetainRecentEvents: 2,
    runtimeTypingExtendMs: 15,
    runtimeUrlFloodThreshold: 2,
    runtimeUrlFloodWindowMs: 100,
    runtimeUserBurstThreshold: 3,
    runtimeUserBurstWindowMs: 100,
    runtimeUserCooldownMs: 60,
    ...configOverrides,
  } satisfies GroupRuntimeDependencies["config"];

  const dependencies: GroupRuntimeDependencies = {
    clearHistory: () => undefined,
    resetRuntimeConversationSummary: async () => undefined,
    knowledgeSnapshot: () => ({ generation: 0, sourceFloorTs: 0 }),
    activeEventDirectory: () => "",
    config,
    appendRuntimeEvent: async (event) => {
      events.push(event);
    },
    appendRuntimeEventAndAdvance: async (event, messageId) => {
      advanced.push({ event, messageId });
    },
    appendTurnRecord: async (turn) => {
      turns.push(turn);
    },
    commitRuntimeCompaction: async (...args) => {
      commits.push(args);
      return true;
    },
    generateConversationCompaction: async () => ({
      summary: "compacted",
      inputTokens: 9,
      outputTokens: 3,
    }),
    loadRecentRuntimeEvents: async () => recentEvents,
    loadRecentTurnRecords: async () => recentTurns,
    loadRuntimeGroupState: async () => runtimeState,
    logger: {
      info: (data, message) => logs.push({ level: "info", data, message }),
      warn: (data, message) => logs.push({ level: "warn", data, message }),
      error: (data, message) => logs.push({ level: "error", data, message }),
    },
    now: () => now,
    setTimeout: (callback, delay) => {
      const timer: FakeTimer = {
        id: nextTimerId++,
        due: now + delay,
        callback,
        cancelled: false,
        unref: () => undefined,
      };
      timers.push(timer);
      return timer as unknown as ReturnType<typeof setTimeout>;
    },
    clearTimeout: (timer) => {
      (timer as unknown as FakeTimer).cancelled = true;
    },
    queueMicrotask: (callback) => microtasks.push(callback),
    ...overrides,
  };

  return {
    runtime: createGroupRuntime(dependencies),
    config: dependencies.config,
    dependencies,
    events,
    advanced,
    turns,
    commits,
    logs,
    setNow(value: number) {
      now = value;
    },
    setRuntimeState(value: RuntimeGroupStateDoc) {
      runtimeState = value;
    },
    setRecentEvents(value: RuntimeEventRecord[]) {
      recentEvents = value;
    },
    setRecentTurns(value: RuntimeTurnRecord[]) {
      recentTurns = value;
    },
    async tick(milliseconds: number) {
      const target = now + milliseconds;
      while (true) {
        const timer = timers
          .filter((candidate) => !candidate.cancelled && candidate.due <= target)
          .sort((a, b) => a.due - b.due || a.id - b.id)[0];
        if (!timer) break;
        now = timer.due;
        timer.cancelled = true;
        timer.callback();
        await flush();
      }
      now = target;
      await flush();
    },
    async drainMicrotasks() {
      while (microtasks.length > 0) {
        microtasks.shift()!();
        await flush();
      }
    },
  };
}

function input(overrides: Partial<IngestMessageInput> = {}): IngestMessageInput {
  return {
    chatId: "-100",
    messageId: 1,
    kind: "user_message",
    uid: "u1",
    name: "Alice",
    text: "hello",
    mediaRefs: [],
    urls: [],
    triggered: true,
    ...overrides,
  };
}

function idlessInput(overrides: Partial<IngestMessageInput> = {}): IngestMessageInput {
  const value = input(overrides);
  delete value.messageId;
  return value;
}

function event(ts: number, text = `event-${ts}`): RuntimeEventRecord {
  return {
    chatId: "-100",
    messageId: ts,
    kind: "user_message",
    uid: "u1",
    name: "Alice",
    text,
    mediaRefs: [],
    urls: [],
    ts,
  };
}

const turnRecord: RuntimeTurnRecord = {
  kind: "passive",
  startedAt: 10,
  completedAt: 20,
  model: "fake",
  needsSearch: false,
  toolCalls: [],
  action: "send",
  messages: ["reply"],
};

test("init restores cursors once and tolerates a load failure", async () => {
  let loads = 0;
  const restored = createHarness({
    loadRuntimeGroupState: async () => {
      loads++;
      return { summary: "old", summaryCursorTs: 44, lastProcessedMessageId: 9, updatedAt: 0 };
    },
  });
  await restored.runtime.init();
  await restored.runtime.init();
  assert.equal(loads, 1);
  assert.equal(restored.runtime.state.lastProcessedMessageId, 9);
  assert.equal(restored.runtime.state.lastProcessedEventTs, 44);

  const failed = createHarness({
    loadRuntimeGroupState: async () => {
      throw new Error("offline");
    },
  });
  await failed.runtime.init();
  await failed.runtime.init();
  assert.equal(failed.logs.filter((log) => log.level === "warn").length, 1);
});

test("loadContext uses the restored cursor and formats persisted events", async () => {
  const harness = createHarness();
  harness.setRuntimeState({ summary: "known", summaryCursorTs: 5, updatedAt: 0 });
  harness.setRecentEvents([event(6)]);
  const context = await harness.runtime.loadContext();
  assert.equal(context.summary, "known");
  assert.equal(context.summaryCursorTs, 5);
  assert.deepEqual(context.recentEvents, [event(6)]);
  assert.match(context.recentEventsText, /Alice\(u1\): event-6/);
});

test("deduplicates deliveries and distinguishes content-changing edits", async () => {
  const harness = createHarness();
  assert.equal((await harness.runtime.ingestUserMessage(input({ ts: 1_000 }))).accepted, true);
  const duplicate = await harness.runtime.ingestUserMessage(input({ ts: 1_001 }));
  assert.equal(duplicate.ignoredReason, "duplicate_message");

  const unchangedEdit = await harness.runtime.ingestUserMessage(
    input({ kind: "edited_message", editDate: 2, urls: ["b", "a"], ts: 1_102 }),
  );
  assert.equal(unchangedEdit.accepted, true);
  const reorderedEdit = await harness.runtime.ingestUserMessage(
    input({ kind: "edited_message", editDate: 3, urls: ["a", "b"], ts: 1_203 }),
  );
  assert.equal(reorderedEdit.ignoredReason, "non_content_edit");
  const changedEdit = await harness.runtime.ingestUserMessage(
    input({ kind: "edited_message", editDate: 4, text: "changed", urls: ["a", "b"], ts: 1_304 }),
  );
  assert.equal(changedEdit.accepted, true);
  assert.equal(harness.advanced.length, 5);
  assert.equal(harness.advanced[1]!.event.ignoredReason, "duplicate_message");
});

test("content signatures include media and replies and expire after seven days", async () => {
  const harness = createHarness();
  const media = [{ source: "telegram", type: "photo", fileId: "one" }];
  const replyTo = { uid: "u2", name: "Bob", text: "quoted", messageId: 8 };
  await harness.runtime.ingestUserMessage(input({ mediaRefs: media, replyTo, ts: 1_000 }));
  const mediaEdit = await harness.runtime.ingestUserMessage(
    input({
      kind: "edited_message",
      editDate: 2,
      mediaRefs: [{ ...media[0]!, fileId: "two" }],
      replyTo,
      ts: 1_101,
    }),
  );
  assert.equal(mediaEdit.accepted, true);
  const replyEdit = await harness.runtime.ingestUserMessage(
    input({
      kind: "edited_message",
      editDate: 3,
      mediaRefs: media,
      replyTo: { ...replyTo, text: "new" },
      ts: 1_202,
    }),
  );
  assert.equal(replyEdit.accepted, true);
  const expired = await harness.runtime.ingestUserMessage(
    input({ kind: "edited_message", editDate: 4, mediaRefs: media, replyTo, ts: 604_801_003 }),
  );
  assert.equal(expired.accepted, true);
});

test("runtime history retains quoted sender identity instead of only quoted text", async () => {
  const harness = createHarness({
    loadRecentRuntimeEvents: async () => [
      {
        chatId: "-100",
        messageId: 21,
        kind: "user_message",
        uid: "42",
        name: "同名",
        text: '[回复 uid 43 同名: "你好"] 你说的？',
        mediaRefs: [],
        urls: [],
        replyTo: { uid: "43", name: "同名", text: "你好", messageId: 19 },
        ts: 1_000,
      },
    ],
  });
  const context = await harness.runtime.loadContext();
  assert.match(context.recentEventsText, /同名\(42\)/);
  assert.match(context.recentEventsText, /reply_to_uid=43 reply_to_name="同名"/);
  assert.match(context.recentEventsText, /reply_to_message_id=19 reply_to_text="你好"/);
});

test("only repeated explicit requests cause a fixed cooldown and one notice", async () => {
  const harness = createHarness();
  for (let index = 0; index < 3; index++) {
    const decision = await harness.runtime.ingestUserMessage(
      input({ messageId: index + 1, text: index === 1 ? "HELLO！" : "hello", ts: 1_000 + index }),
    );
    assert.equal(decision.allowAiTrigger, true);
    assert.equal(decision.abuseNoticeSeconds, undefined);
  }
  const burst = await harness.runtime.ingestUserMessage(
    input({ messageId: 4, text: "h e l l o", ts: 1_040 }),
  );
  assert.equal(burst.ignoredReason, "repeated_bot_requests");
  assert.equal(burst.abuseNoticeSeconds, 1);
  assert.equal(burst.allowAiTrigger, false);
  const cooldown = await harness.runtime.ingestUserMessage(
    input({ messageId: 5, text: "different request", ts: 1_099 }),
  );
  assert.equal(cooldown.ignoredReason, "repeated_bot_requests");
  assert.equal(cooldown.abuseNoticeSeconds, undefined);
  const recovered = await harness.runtime.ingestUserMessage(input({ messageId: 6, ts: 1_100 }));
  assert.equal(recovered.allowAiTrigger, true);
  const otherUser = await harness.runtime.ingestUserMessage(
    input({ messageId: 8, uid: "u2", text: "hello", ts: 1_041 }),
  );
  assert.equal(otherUser.accepted, true);
});

test("batch sharing music, pictures and links never limits a later explicit request", async () => {
  const harness = createHarness();
  for (let index = 0; index < 50; index++) {
    const shared = await harness.runtime.ingestUserMessage(
      input({
        messageId: index,
        triggered: false,
        text: "same caption",
        mediaRefs: [{ type: index % 2 ? "audio" : "image", fileId: `${index}` }],
        urls: ["a", "b", "c", "d"],
        ts: 1_000 + index,
      }),
    );
    assert.equal(shared.accepted, true);
    assert.equal(shared.allowMediaTools, true);
    assert.equal(shared.allowWebSearch, true);
  }
  const ping = await harness.runtime.ingestUserMessage(
    input({
      messageId: 51,
      text: "@test_bot 该听歌啦",
      mediaRefs: [{ type: "audio", source: "reply_to", fileId: "one-song" }],
      ts: 1_050,
    }),
  );
  assert.equal(ping.allowAiTrigger, true);
  assert.equal(ping.allowWebSearch, true);
  assert.equal(ping.allowMediaTools, true);
  assert.doesNotMatch(ping.lateBindingStatus, /flood|ignored=/);
});

test("distinct requests, attachments and reply targets are not repeated harassment", async () => {
  for (const variant of ["text", "media", "reply"] as const) {
    const harness = createHarness();
    for (let index = 0; index < 20; index++) {
      const decision = await harness.runtime.ingestUserMessage(
        input({
          messageId: index,
          text: variant === "text" ? `request ${index}` : "看看这个",
          ...(variant === "media"
            ? { mediaRefs: [{ type: "image", fileId: `file-${index}` }] }
            : {}),
          ...(variant === "reply"
            ? { replyTo: { uid: "bot", name: "cat", text: "reply", messageId: index } }
            : {}),
          ts: 1_000 + index,
        }),
      );
      assert.equal(decision.allowAiTrigger, true, variant);
    }
  }
});

test("admins bypass harassment gates, including an already active cooldown", async () => {
  const harness = createHarness();
  for (let index = 0; index < 4; index++) {
    await harness.runtime.ingestUserMessage(input({ messageId: index, ts: 1_000 + index }));
  }
  for (let index = 4; index < 30; index++) {
    const decision = await harness.runtime.ingestUserMessage(
      input({ messageId: index, ts: 1_000 + index, isAdmin: true }),
    );
    assert.equal(decision.allowAiTrigger, true);
    assert.equal(decision.abuseNoticeSeconds, undefined);
  }
  const duplicate = await harness.runtime.ingestUserMessage(
    input({ messageId: 29, ts: 1_030, isAdmin: true }),
  );
  assert.equal(duplicate.ignoredReason, "duplicate_message");
});

test("ordinary chat and sharing stay accepted during cooldown; duplicates do not add strikes", async () => {
  const harness = createHarness();
  for (let index = 0; index < 20; index++) {
    await harness.runtime.ingestUserMessage(input({ messageId: 1, ts: 1_000 + index }));
  }
  for (let index = 2; index < 4; index++) {
    assert.equal(
      (await harness.runtime.ingestUserMessage(input({ messageId: index, ts: 1_020 + index })))
        .allowAiTrigger,
      true,
    );
  }
  assert.equal(
    (await harness.runtime.ingestUserMessage(input({ messageId: 4, ts: 1_024 }))).allowAiTrigger,
    false,
  );
  const chat = await harness.runtime.ingestUserMessage(
    input({ messageId: 5, triggered: false, ts: 1_025 }),
  );
  assert.equal(chat.accepted, true);
  assert.equal(chat.allowMediaTools, true);
  assert.equal(chat.allowWebSearch, true);
});

test("old repeated requests expire without leaving a penalty", async () => {
  const harness = createHarness();
  for (let index = 0; index < 12; index++) {
    const decision = await harness.runtime.ingestUserMessage(
      input({ messageId: index, ts: 1_000 + index * 101 }),
    );
    assert.equal(decision.allowAiTrigger, true);
  }
});

test("hot chat enters quiet mode, keeps explicit triggers eligible, and blocks proactive", async () => {
  const harness = createHarness();
  for (let index = 0; index < 3; index++) {
    await harness.runtime.ingestUserMessage(
      input({ messageId: index + 1, uid: `u${index}`, text: `${index}`, ts: 1_000 + index }),
    );
  }
  assert.equal(harness.runtime.state.quietUntilMs, 1_082);
  assert.equal(harness.runtime.canRunProactive(), false);
  const triggered = await harness.runtime.ingestUserMessage(
    input({ messageId: 4, uid: "u4", text: "ping", ts: 1_003, triggered: true }),
  );
  assert.equal(triggered.allowAiTrigger, true);
  assert.match(triggered.lateBindingStatus, /quiet_mode_until=/);
  const passive = await harness.runtime.ingestUserMessage(
    input({ messageId: 5, uid: "u5", text: "passive", ts: 1_004, triggered: false }),
  );
  assert.equal(passive.allowAiTrigger, false);
  harness.setNow(1_200);
  assert.equal(harness.runtime.canRunProactive(), true);
});

test("persists message-id events atomically and id-less events directly", async () => {
  const harness = createHarness();
  await harness.runtime.ingestUserMessage(input({ messageId: 7, updateId: 70, ts: 1_000 }));
  await harness.runtime.ingestUserMessage(idlessInput({ updateId: 71, text: "idless", ts: 1_001 }));
  assert.equal(harness.advanced.length, 1);
  assert.equal(harness.advanced[0]!.messageId, 7);
  assert.equal(harness.events.length, 1);
  assert.equal(harness.runtime.state.lastProcessedMessageId, 7);
  assert.equal(harness.runtime.state.lastProcessedEventTs, 1_001);

  const failed = createHarness({
    appendRuntimeEventAndAdvance: async () => {
      throw new Error("write failed");
    },
  });
  await assert.rejects(failed.runtime.ingestUserMessage(input()), /write failed/);
  assert.equal(failed.runtime.canRunProactive(), true);
});

test("passive turns debounce to the latest turn, extend typing, and honor max delay", async () => {
  const harness = createHarness();
  const order: string[] = [];
  harness.runtime.schedulePassiveTurn({
    label: "one",
    execute: async () => void order.push("one"),
  });
  await harness.tick(10);
  harness.runtime.schedulePassiveTurn({
    label: "two",
    execute: async () => void order.push("two"),
  });
  await harness.tick(14);
  assert.equal(order.length, 0);
  await harness.tick(1);
  assert.deepEqual(order, ["two"]);
  assert.equal(harness.runtime.getStatusSnapshot().pendingSinceMs, null);

  harness.runtime.schedulePassiveTurn({
    label: "three",
    execute: async () => void order.push("three"),
  });
  for (let index = 0; index < 3; index++) {
    await harness.tick(10);
    harness.runtime.schedulePassiveTurn({
      label: `latest-${index}`,
      execute: async () => void order.push(`latest-${index}`),
    });
  }
  await harness.tick(20);
  assert.deepEqual(order, ["two", "latest-2"]);
});

test("reset clears pending turns, command expiry timers, and history without stopping new work", async () => {
  const cleared: string[] = [];
  let resets = 0;
  const harness = createHarness({
    clearHistory: (groupId) => void cleared.push(groupId),
    resetRuntimeConversationSummary: async () => {
      resets++;
    },
  });
  const order: string[] = [];
  harness.runtime.schedulePassiveTurn({
    label: "old-passive",
    execute: async () => void order.push("old-passive"),
  });
  harness.runtime.scheduleCommandTurn({
    label: "old-command",
    execute: async () => void order.push("old-command"),
    onExpired: async () => void order.push("expired"),
  });
  const revision = harness.runtime.getActivityRevision();
  await harness.runtime.resetConversation();
  await harness.tick(61_000);
  await harness.drainMicrotasks();
  assert.equal(order.length, 0);
  assert.deepEqual(cleared, ["-100"]);
  assert.equal(resets, 1);
  assert.ok(harness.runtime.getActivityRevision() > revision);
  assert.equal(harness.runtime.getStatusSnapshot().debouncing, false);
  harness.runtime.scheduleCommandTurn({
    label: "new-command",
    execute: async (signal) => {
      assert.equal(signal.aborted, false);
      order.push("new-command");
    },
  });
  await harness.drainMicrotasks();
  assert.deepEqual(order, ["new-command"]);
});

test("reset aborts the active turn while keeping its lock until it drains", async () => {
  const harness = createHarness();
  const gate = deferred();
  let activeSignal: AbortSignal | undefined;
  const active = harness.runtime.runProactiveTurn(async (signal) => {
    activeSignal = signal;
    await gate.promise;
  });
  harness.runtime.schedulePassiveTurn({
    label: "old-dirty",
    execute: async () => assert.fail("old dirty turn survived reset"),
  });
  await harness.runtime.resetConversation();
  assert.equal(activeSignal?.aborted, true);
  assert.equal(harness.runtime.state.running, true);
  assert.equal(harness.runtime.state.dirty, false);
  let delivered = false;
  harness.runtime.schedulePassiveTurn({
    label: "new-passive",
    execute: async (signal) => {
      assert.equal(signal.aborted, false);
      delivered = true;
    },
  });
  assert.equal(delivered, false);
  gate.resolve();
  await active;
  await harness.tick(50);
  assert.equal(delivered, true);
});

test("a passive arrival during a running turn marks dirty and runs after a fresh debounce", async () => {
  const harness = createHarness();
  const gate = deferred();
  const order: string[] = [];
  harness.runtime.schedulePassiveTurn({
    label: "running",
    execute: async () => {
      order.push("running");
      await gate.promise;
    },
  });
  await harness.tick(20);
  harness.runtime.schedulePassiveTurn({
    label: "dirty",
    execute: async () => void order.push("dirty"),
  });
  assert.equal(harness.runtime.state.dirty, true);
  gate.resolve();
  await flush();
  assert.equal(harness.runtime.state.dirty, false);
  await harness.tick(19);
  assert.deepEqual(order, ["running"]);
  await harness.tick(1);
  assert.deepEqual(order, ["running", "dirty"]);
});

test("command turns run FIFO and wait behind passive work", async () => {
  const harness = createHarness();
  const order: string[] = [];
  harness.runtime.schedulePassiveTurn({
    label: "passive",
    execute: async () => void order.push("passive"),
  });
  for (const label of ["command-1", "command-2"]) {
    harness.runtime.scheduleCommandTurn({ label, execute: async () => void order.push(label) });
  }
  await harness.drainMicrotasks();
  assert.equal(order.length, 0);
  await harness.tick(20);
  await harness.drainMicrotasks();
  assert.deepEqual(order, ["passive", "command-1", "command-2"]);

  const direct = createHarness();
  direct.runtime.scheduleCommandTurn({ label: "now", execute: async () => void order.push("now") });
  assert.equal(direct.runtime.canRunProactive(), false);
  await direct.drainMicrotasks();
  assert.equal(order.at(-1), "now");
});

test("proactive locks and activity revisions cover ingestion and explicit activity", async () => {
  const harness = createHarness();
  assert.equal(harness.runtime.getActivityRevision(), 0);
  const release = harness.runtime.beginIncomingActivity();
  assert.equal(harness.runtime.getActivityRevision(), 1);
  assert.equal(harness.runtime.canRunProactive(), false);
  release();
  release();
  assert.equal(harness.runtime.canRunProactive(), true);

  const load = deferred<RuntimeGroupStateDoc>();
  const ingesting = createHarness({ loadRuntimeGroupState: () => load.promise });
  const ingestPromise = ingesting.runtime.ingestUserMessage(input());
  assert.equal(ingesting.runtime.getActivityRevision(), 1);
  assert.equal(ingesting.runtime.canRunProactive(), false);
  load.resolve({ summary: "", summaryCursorTs: 0, updatedAt: 0 });
  await ingestPromise;
  assert.equal(ingesting.runtime.canRunProactive(), true);

  const gate = deferred();
  const proactive = harness.runtime.runProactiveTurn(() => gate.promise);
  assert.equal(harness.runtime.state.running, true);
  assert.equal(await harness.runtime.runProactiveTurn(async () => undefined), false);
  gate.resolve();
  assert.equal(await proactive, true);
  assert.equal(harness.runtime.state.running, false);
});

test("records bot text or sticker events and treats persistence as best effort", async () => {
  const harness = createHarness();
  await harness.runtime.recordBotMessages({ messages: ["one", "two"] });
  await harness.runtime.recordBotMessages({ messages: [], stickerFileId: "sticker" });
  await harness.runtime.recordBotMessages({ messages: [], stickerFileId: null });
  assert.deepEqual(
    harness.events.map((item) => item.text),
    ["one", "two", "[贴纸: sticker]"],
  );
  assert.equal(harness.events[0]!.chatId, "-100");
  assert.equal(harness.events[0]!.name, "test_bot");
  assert.deepEqual(harness.events[2]!.mediaRefs, [{ type: "sticker", fileId: "sticker" }]);
  const replyTo = { uid: "2", name: "Alice", messageId: 10 };
  await harness.runtime.recordBotMessages({ messages: ["收到"], messageId: 11, replyTo });
  assert.equal(harness.events[3]?.messageId, 11);
  assert.deepEqual(harness.events[3]?.replyTo, replyTo);

  const failed = createHarness({
    appendRuntimeEvent: async () => {
      throw new Error("write failed");
    },
  });
  await failed.runtime.recordBotMessages({ messages: ["ignored"] });
  assert.match(failed.logs[0]!.message, /persistence failed/);
});

test("records turns, skips compaction below both thresholds, and survives write failure", async () => {
  let compactions = 0;
  const harness = createHarness({
    generateConversationCompaction: async () => {
      compactions++;
      return { summary: "unused" };
    },
  });
  harness.setRecentEvents([event(1), event(2)]);
  await harness.runtime.recordTurn(turnRecord);
  assert.deepEqual(harness.turns, [turnRecord]);
  assert.equal(compactions, 0);

  const failed = createHarness({
    appendTurnRecord: async () => {
      throw new Error("write failed");
    },
    generateConversationCompaction: async () => {
      throw new Error("must not run");
    },
  });
  await failed.runtime.recordTurn(turnRecord);
  assert.equal(failed.logs.length, 1);
  assert.match(failed.logs[0]!.message, /turn persistence failed/);
});

test("compacts by event count, retains the working tail, filters turns, and commits atomically", async () => {
  const retired = [{ item: "作业未完成", eventId: "source", quote: "作业完成了" }];
  const harness = createHarness();
  harness.setNow(9_000);
  harness.setRuntimeState({ summary: "previous", summaryCursorTs: 5, updatedAt: 0 });
  harness.setRecentEvents([
    { ...event(10), eventId: "source" },
    event(20),
    event(30),
    event(40),
    event(50),
  ]);
  harness.setRecentTurns([
    { ...turnRecord, startedAt: 15 },
    { ...turnRecord, startedAt: 35 },
  ]);
  let request:
    | Parameters<GroupRuntimeDependencies["generateConversationCompaction"]>[0]
    | undefined;
  harness.dependencies.generateConversationCompaction = async (params) => {
    request = params;
    return { summary: "new", inputTokens: 7, outputTokens: 2, retired };
  };
  await harness.runtime.maybeCompact();
  assert.match(request!.eventText, /event-10/);
  assert.match(request!.eventText, /event-30/);
  assert.doesNotMatch(request!.eventText, /event-40/);
  assert.match(request!.turnText, /startedAt|reply|passive/);
  assert.equal(harness.commits.length, 1);
  assert.deepEqual(harness.commits[0], [
    {
      oldCursorTs: 5,
      newCursorTs: 30,
      summary: "new",
      inputTokens: 7,
      outputTokens: 2,
      createdAt: 9_000,
    },
    { summary: "new", summaryCursorTs: 30, lastCompactedAt: 9_000 },
    { drafts: [], retired, scope: { generation: 0, sourceFloorTs: 0, sourceIds: ["source"] } },
  ]);
});

test("compacts by token estimate and does nothing when the retained tail is all events", async () => {
  let generated = 0;
  const harness = createHarness(
    {
      generateConversationCompaction: async () => {
        generated++;
        return { summary: "new" };
      },
    },
    { runtimeMaxRecentEvents: 100, runtimeMaxContextEstTokens: 5 },
  );
  harness.setRecentEvents([event(10, "x".repeat(30)), event(20), event(30)]);
  await harness.runtime.maybeCompact();
  assert.equal(generated, 1);

  const retained = createHarness(
    {},
    { runtimeMaxContextEstTokens: 1, runtimeRetainRecentEvents: 3 },
  );
  retained.setRecentEvents([event(10), event(20), event(30)]);
  await retained.runtime.maybeCompact();
  assert.equal(retained.commits.length, 0);
});

test("compaction is single-flight, retries after generation failure, and propagates commit failure", async () => {
  const generation = deferred<{ summary: string }>();
  let calls = 0;
  const harness = createHarness({
    generateConversationCompaction: async () => {
      calls++;
      return generation.promise;
    },
  });
  harness.setRecentEvents([event(10), event(20), event(30), event(40), event(50)]);
  const first = harness.runtime.maybeCompact();
  await flush();
  await harness.runtime.maybeCompact();
  assert.equal(calls, 1);
  generation.resolve({ summary: "new" });
  await first;
  await harness.runtime.maybeCompact();
  assert.equal(calls, 2);

  let attempts = 0;
  const generationFailure = createHarness({
    generateConversationCompaction: async () => {
      attempts++;
      throw new Error("AI failed");
    },
  });
  generationFailure.setRecentEvents([event(10), event(20), event(30), event(40), event(50)]);
  await assert.rejects(generationFailure.runtime.maybeCompact(), /AI failed/);
  await generationFailure.runtime.maybeCompact();
  assert.equal(attempts, 1);
  generationFailure.setNow(31_000);
  await assert.rejects(generationFailure.runtime.maybeCompact(), /AI failed/);
  assert.equal(attempts, 2);
  assert.equal(generationFailure.commits.length, 0);

  const commitFailure = createHarness({
    commitRuntimeCompaction: async () => {
      throw new Error("transaction failed");
    },
  });
  commitFailure.setRecentEvents([event(10), event(20), event(30), event(40), event(50)]);
  await assert.rejects(commitFailure.runtime.maybeCompact(), /transaction failed/);
});

test("closing cancels the active turn, waits for it, and discards queued work", async () => {
  const { runtime, drainMicrotasks } = createHarness();
  const release = deferred();
  let activeSignal: AbortSignal | undefined;
  let queuedRan = false;
  runtime.scheduleCommandTurn({
    label: "active",
    execute: async (signal) => {
      activeSignal = signal;
      await release.promise;
    },
  });
  await drainMicrotasks();
  runtime.scheduleCommandTurn({
    label: "queued",
    execute: async () => {
      queuedRan = true;
    },
  });
  let closed = false;
  const closing = runtime.close().then(() => {
    closed = true;
  });
  await flush();
  assert.equal(activeSignal?.aborted, true);
  assert.equal(closed, false);
  release.resolve();
  await closing;
  await drainMicrotasks();
  assert.equal(queuedRan, false);
  assert.equal(runtime.state.running, false);
});

test("compaction keeps every event sharing the retained boundary timestamp", async () => {
  const harness = createHarness();
  harness.setRecentEvents([event(10), event(20), event(30), event(30), event(40)]);
  await harness.runtime.maybeCompact();
  assert.equal(harness.commits[0]?.[1].summaryCursorTs, 20);
});

test("command admission reports a full queue and expires requests while another turn runs", async () => {
  const { runtime, tick } = createHarness();
  const release = deferred();
  const running = runtime.runProactiveTurn(() => release.promise);
  let expired = 0;
  const command = {
    label: "queued",
    execute: async () => assert.fail("expired command must not call the model"),
    onExpired: async () => {
      expired++;
    },
  };
  for (let i = 0; i < 8; i++) assert.equal(runtime.scheduleCommandTurn(command), true);
  assert.equal(runtime.scheduleCommandTurn(command), false);
  await tick(60_000);
  assert.equal(expired, 8);
  release.resolve();
  await running;
  await runtime.close();
});
