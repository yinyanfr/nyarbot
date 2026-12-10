import assert from "node:assert/strict";
import test from "node:test";
import { APICallError } from "ai";
import type { DiaryDependencies } from "./diary.js";
import type { DiaryObservationV2 } from "../global.d.js";

Object.assign(process.env, {
  BOT_USERNAME: "test_bot",
  BOT_API_KEY: "test",
  TG_ADMIN_UID: "1",
  TG_GROUP_ID: "-1",
  DEEPSEEK_API_KEY: "test",
  TAVILY_API_KEY: "test",
  CF_AIG_TOKEN: "test",
  CF_ACCOUNT_ID: "test",
  DATABASE_BACKUP_PASSPHRASE: "correct horse battery staple",
});

const { createDiaryService, channelPublicationLink } = await import("./diary.js");
const githubPush = { owner: "owner", repo: "repo", path: "diary", commitSha: "commit" };

test("channel message links support public/private channels and never invent historical IDs", () => {
  assert.equal(channelPublicationLink('{"messageId":42}', "@diary"), "https://t.me/diary/42");
  assert.equal(channelPublicationLink('{"messageId":42}', "-10012345"), "https://t.me/c/12345/42");
  for (const detail of ["sent", "legacy", "{broken", '{"messageId":-1}', '{"messageId":"42"}'])
    assert.equal(channelPublicationLink(detail, "-10012345"), null);
});

const observation: DiaryObservationV2 = {
  schemaVersion: 2,
  id: "o1",
  recordedAt: "2026-08-11T10:00:00+08:00",
  localDate: "2026-08-11",
  event: "Alice discussed testing",
  confidence: "fact",
  salience: 5,
  status: "active",
};

function diaryFixture(overrides: Partial<DiaryDependencies> = {}) {
  const records: unknown[] = [];
  const generated: unknown[] = [];
  const notificationDates: string[] = [];
  const publications = new Map<string, string>();
  const dependencies: Partial<DiaryDependencies> = {
    buildBotRulesContext: () => "",
    config: {
      githubRepo: "owner/repo",
      githubToken: "test-token",
      tgDiaryChannelId: "-2",
      appTimezone: "Asia/Shanghai",
    } as DiaryDependencies["config"],
    now: () =>
      ({
        hour: () => 1,
        minute: () => 0,
        subtract: (days: number) => ({
          format: () => `2026-08-${String(12 - days).padStart(2, "0")}`,
        }),
      }) as ReturnType<DiaryDependencies["now"]>,
    yesterdayDateStr: () => "2026-08-11",
    listActiveDiaryObservationsByDate: async () => [observation],
    getDiaryEntries: async () => [],
    loadRuntimeEventsForLocalDate: async () => [],
    getGeneratedDiary: async () => null,
    getDiaryPublication: async (date, destination) =>
      publications.get(`${date}:${destination}`) ?? (overrides.getGeneratedDiary ? "legacy" : null),
    markDiaryPublication: async (date, destination, detail) => {
      publications.set(`${date}:${destination}`, detail);
    },
    hasDiaryNotificationBeenSent: async (date) => notificationDates.includes(date),
    hasTerminalDiaryGenerationFailure: async () => false,
    markDiaryNotificationSent: async (date) => {
      notificationDates.push(date);
    },
    writeGeneratedDiary: async (...args) => {
      generated.push(args);
    },
    appendDiaryGenerationRecord: async (record) => {
      records.push(record);
    },
    generateText: (async (input: Parameters<DiaryDependencies["generateText"]>[0]) =>
      "messages" in input
        ? { text: "2026-08-11 猫娘日记\n正文", usage: { inputTokens: 10, outputTokens: 20 } }
        : { text: "导读" }) as DiaryDependencies["generateText"],
    ensureWordcloudArtifactForDateWithRetry: async () => null,
    pushDiaryToGithub: async () => githubPush,
    waitForGithubPagesPublish: async () => ({ ready: true, state: "ready", detail: "ok" }),
    makeInputFile: (_data, fileName) => ({ fileName }) as never,
    delay: async () => undefined,
    getPersonaLabel: () => "persona",
    formatTimestamp: () => "12:34",
    logger: {
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    } as unknown as DiaryDependencies["logger"],
    ...overrides,
  };
  return { service: createDiaryService(dependencies), records, generated, notificationDates };
}

test("manual retry bypasses terminal failures and publishes with scheduled callbacks", async () => {
  const sent: string[] = [];
  const f = diaryFixture({
    hasTerminalDiaryGenerationFailure: async () => true,
    pushDiaryToGithub: async () => {
      sent.push("github");
      return githubPush;
    },
  });
  f.service.initDiaryCallbacks({
    sendText: async () => {
      sent.push("group");
    },
    sendChannelText: async () => {
      sent.push("channel");
    },
    sendChannelPhoto: async () => {
      sent.push("photo");
    },
  });
  await f.service.checkAndGenerateDiary();
  assert.equal(f.generated.length, 0);
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "published");
  assert.equal(f.generated.length, 1);
  assert.deepEqual(sent, ["channel", "github", "group"]);
  assert.deepEqual(f.notificationDates, ["2026-08-11"]);
});

test("new diary notifications link to the persisted channel message without waiting for Pages", async () => {
  let generated: string | null = null;
  const publications = new Map<string, string>();
  const notices: string[] = [];
  const f = diaryFixture({
    config: {
      githubRepo: "owner/repo",
      githubToken: "token",
      tgDiaryChannelId: "-10012345",
      appTimezone: "Asia/Shanghai",
    } as DiaryDependencies["config"],
    getGeneratedDiary: async () => generated,
    writeGeneratedDiary: async (_date, text) => {
      generated = text;
    },
    getDiaryPublication: async (_date, key) => publications.get(key) ?? null,
    markDiaryPublication: async (_date, key, detail) => {
      publications.set(key, detail);
    },
    waitForGithubPagesPublish: async () => assert.fail("must not wait for Pages"),
  });
  let channelSends = 0;
  f.service.initDiaryCallbacks({
    sendText: async (text) => {
      notices.push(text);
    },
    sendChannelText: async () => {
      channelSends++;
      return 42;
    },
    sendChannelPhoto: async () => assert.fail("no photo"),
  });
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "published");
  assert.match(notices[0]!, /https:\/\/t.me\/c\/12345\/42/);
  assert.equal(publications.get("channel"), '{"messageId":42}');
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "already_generated");
  assert.equal(channelSends, 1);
});

test("manual retry refuses invalid dates, existing diaries, and unavailable service", async () => {
  const f = diaryFixture();
  for (const date of ["nope", "2026-02-30", "2026-08-12", "2026-08-13"]) {
    assert.equal(await f.service.retryAndPublishDiary(date), "invalid_date");
  }
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "stopped");
  const existing = diaryFixture({
    getGeneratedDiary: async () => "saved",
    hasDiaryNotificationBeenSent: async () => true,
  });
  assert.equal(await existing.service.retryAndPublishDiary("2026-08-11"), "legacy_unverified");
  assert.equal(existing.generated.length, 0);
  await f.service.stopDiaryService();
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "stopped");
});

test("manual retry distinguishes no material, generation failure, and publication failure", async () => {
  for (const [overrides, expected] of [
    [{ listActiveDiaryObservationsByDate: async () => [] }, "no_material"],
    [
      {
        generateText: async () => {
          throw new Error("model unavailable");
        },
      },
      "failed",
    ],
    [
      {
        pushDiaryToGithub: async () => {
          throw new Error("github unavailable");
        },
      },
      "publish_incomplete",
    ],
  ] as const) {
    const f = diaryFixture(overrides as Partial<DiaryDependencies>);
    f.service.initDiaryCallbacks({
      sendText: async () => undefined,
      sendChannelText: async () => undefined,
      sendChannelPhoto: async () => undefined,
    });
    assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), expected);
  }
});

test("manual retry resumes a saved diary after GitHub fails without republishing its channel", async () => {
  const state = new Map<string, string>();
  let saved: string | null = null;
  let pushes = 0;
  let channel = 0;
  const notices: string[] = [];
  const f = diaryFixture({
    getGeneratedDiary: async () => saved,
    writeGeneratedDiary: async (_date, diary) => {
      saved = diary;
    },
    getDiaryPublication: async (_date, destination) => state.get(destination) ?? null,
    markDiaryPublication: async (_date, destination, detail) => {
      state.set(destination, detail);
    },
    pushDiaryToGithub: async () => {
      if (++pushes === 1) throw new Error("temporarily unavailable");
      return { owner: "owner", repo: "repo", path: "diary", commitSha: "commit" };
    },
  });
  f.service.initDiaryCallbacks({
    sendChannelText: async () => {
      channel++;
    },
    sendChannelPhoto: async () => assert.fail("no artifact"),
    sendText: async (text) => {
      notices.push(text);
    },
  });
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "publish_incomplete");
  assert.equal(notices.length, 1);
  assert.doesNotMatch(notices[0]!, /github\.io/);
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "published");
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "already_generated");
  assert.equal(f.records.length, 1);
  assert.equal(channel, 1);
  assert.equal(pushes, 2);
  assert.equal(notices.length, 1);
});

test("Pages is never checked and old channel records do not invent a link", async () => {
  const stage = new Map([["github", JSON.stringify(githubPush)]]);
  let delivered = false;
  let checks = 0;
  const f = diaryFixture({
    getGeneratedDiary: async () => "日记",
    getDiaryPublication: async (_date, key) =>
      stage.get(key) ?? (key === "channel" ? "sent" : null),
    markDiaryPublication: async (_date, key, detail) => {
      stage.set(key, detail);
    },
    hasDiaryNotificationBeenSent: async () => delivered,
    markDiaryNotificationSent: async () => {
      delivered = true;
    },
    pushDiaryToGithub: async () => assert.fail("commit was already pushed"),
    waitForGithubPagesPublish: async (_commit, _signal, singleCheck) => {
      assert.equal(singleCheck, true);
      if (++checks === 1) throw new Error("Pages API unavailable");
      return { ready: true, state: "ready" };
    },
  });
  let notices = 0;
  f.service.initDiaryCallbacks({
    sendText: async (text) => {
      notices++;
      assert.doesNotMatch(text, /github\.io/);
    },
    sendChannelText: async () => assert.fail("channel already published"),
    sendChannelPhoto: async () => assert.fail("channel already published"),
  });
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "published");
  assert.equal(notices, 1);
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "already_generated");
  assert.equal(stage.get("github_pages"), undefined);
  assert.equal(checks, 0);
  assert.equal(notices, 1);
});

test("manual recovery only publishes the selected legacy destination and can recover a skipped GitHub push", async () => {
  const stage = new Map([
    ["channel", "legacy"],
    ["github", "legacy"],
  ]);
  let sent = 0;
  let pushes = 0;
  const f = diaryFixture({
    getGeneratedDiary: async () => "日记",
    getDiaryPublication: async (_date, key) => stage.get(key) ?? null,
    markDiaryPublication: async (_date, key, detail) => {
      stage.set(key, detail);
    },
    hasDiaryNotificationBeenSent: async () => true,
    pushDiaryToGithub: async () => {
      pushes++;
      return githubPush;
    },
  });
  f.service.initDiaryCallbacks({
    sendText: async () => assert.fail("group was already notified"),
    sendChannelText: async () => {
      sent++;
    },
    sendChannelPhoto: async () => assert.fail("no artifact"),
  });
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11", "channel"), "published");
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11", "channel"), "published");
  assert.equal(sent, 1);
  assert.equal(pushes, 0);
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "legacy_unverified");
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11", "github"), "published");
  assert.equal(pushes, 1);
  assert.equal(sent, 1);
  stage.set("github", "skipped");
  stage.delete("github_pages");
  assert.equal(await f.service.retryAndPublishDiary("2026-08-11"), "published");
  assert.equal(pushes, 2);
});

test("manual retry shares scheduler exclusion and is aborted and awaited on shutdown", async () => {
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const f = diaryFixture({
    generateText: (async (input: Parameters<DiaryDependencies["generateText"]>[0]) => {
      started();
      await new Promise<void>((resolve) =>
        input.abortSignal?.addEventListener("abort", () => resolve(), { once: true }),
      );
      input.abortSignal?.throwIfAborted();
      return { text: "unused" };
    }) as DiaryDependencies["generateText"],
  });
  f.service.initDiaryCallbacks({
    sendText: async () => undefined,
    sendChannelText: async () => undefined,
    sendChannelPhoto: async () => undefined,
  });
  const retry = f.service.retryAndPublishDiary("2026-08-11");
  await ready;
  assert.equal(await f.service.retryAndPublishDiary("2026-08-10"), "busy");
  await f.service.checkAndGenerateDiary();
  await f.service.stopDiaryService();
  assert.equal(await retry, "publish_incomplete");
  assert.equal(f.generated.length, 0);
});

test("material precedence is observations, legacy entries, then bounded runtime events", async () => {
  let legacyCalls = 0;
  let runtimeCalls = 0;
  const observations = diaryFixture({
    getDiaryEntries: async () => (legacyCalls++, []),
    loadRuntimeEventsForLocalDate: async () => (runtimeCalls++, []),
  });
  assert.ok(await observations.service.generateDiaryForDate("2026-08-11"));
  assert.equal(legacyCalls, 0);
  assert.equal(runtimeCalls, 0);

  let request = "";
  const legacy = diaryFixture({
    listActiveDiaryObservationsByDate: async () => [],
    getDiaryEntries: async () => [{ ts: 1, content: "legacy material" }],
    loadRuntimeEventsForLocalDate: async () => (runtimeCalls++, []),
    generateText: (async (input: unknown) => {
      request = JSON.stringify(input);
      return { text: "diary" };
    }) as unknown as DiaryDependencies["generateText"],
  });
  await legacy.service.generateDiaryForDate("2026-08-11");
  assert.match(request, /legacy material/);

  const runtime = diaryFixture({
    listActiveDiaryObservationsByDate: async () => [],
    getDiaryEntries: async () => [],
    loadRuntimeEventsForLocalDate: async () => [
      {
        id: 1,
        groupId: "-1",
        chatId: "-1",
        updateId: 1,
        messageId: 1,
        uid: "u",
        name: "Alice",
        text: "runtime",
        ts: 1,
        kind: "user_message",
        mediaRefs: [],
        urls: [],
      },
      {
        id: 2,
        groupId: "-1",
        chatId: "-1",
        updateId: 2,
        messageId: 2,
        uid: "system",
        name: "system",
        text: "hidden",
        ts: 2,
        kind: "system",
        mediaRefs: [],
        urls: [],
      },
    ],
    generateText: (async (input: unknown) => {
      request = JSON.stringify(input);
      return { text: "diary" };
    }) as DiaryDependencies["generateText"],
  });
  await runtime.service.generateDiaryForDate("2026-08-11");
  assert.match(request, /runtime/);
  assert.doesNotMatch(request, /hidden/);
});

test("records successful, empty, and thrown generation attempts", async () => {
  const success = diaryFixture();
  await success.service.generateDiaryForDate("2026-08-11");
  assert.deepEqual(
    success.records.map((r) => (r as { status: string }).status),
    ["success"],
  );
  assert.equal((success.records[0] as { inputTokens: number }).inputTokens, 10);

  for (const generateText of [
    async () => ({ text: " " }),
    async () => {
      throw new Error("model down");
    },
  ]) {
    const failed = diaryFixture({
      generateText: generateText as unknown as DiaryDependencies["generateText"],
    });
    assert.equal(await failed.service.generateDiaryForDate("2026-08-11"), null);
    assert.equal((failed.records[0] as { status: string }).status, "failed");
  }
});

test("retries diary generation on errors and empty output without nested SDK retries", async () => {
  let attempts = 0;
  const delays: number[] = [];
  const f = diaryFixture({
    delay: async (milliseconds) => {
      delays.push(milliseconds);
    },
    generateText: (async (input: Parameters<DiaryDependencies["generateText"]>[0]) => {
      assert.equal(input.maxRetries, 0);
      attempts++;
      if (attempts === 1) throw new Error("temporary outage");
      if (attempts === 2) return { text: " " };
      return { text: "第三次成功", usage: { inputTokens: 8, outputTokens: 4 } };
    }) as unknown as DiaryDependencies["generateText"],
  });

  assert.equal(await f.service.generateDiaryForDate("2026-08-11"), "第三次成功");
  assert.equal(attempts, 3);
  assert.deepEqual(delays, [1_000, 2_000]);
  assert.deepEqual(
    f.records.map((record) => (record as { status: string }).status),
    ["success"],
  );
});

test("removes known prohibited material before the first diary request", async () => {
  let request = "";
  const f = diaryFixture({
    listActiveDiaryObservationsByDate: async () => [],
    getDiaryEntries: async () => [],
    loadRuntimeEventsForLocalDate: async () => [
      {
        id: 1,
        groupId: "-1",
        chatId: "-1",
        updateId: 1,
        messageId: 1,
        uid: "u",
        name: "Alice",
        text: "幼小女孩性感的移动",
        ts: 1,
        kind: "user_message",
        mediaRefs: [],
        urls: [],
      },
      {
        id: 2,
        groupId: "-1",
        chatId: "-1",
        updateId: 2,
        messageId: 2,
        uid: "u",
        name: "Alice",
        text: "今天吃了烤串",
        ts: 2,
        kind: "user_message",
        mediaRefs: [],
        urls: [],
      },
      {
        id: 3,
        groupId: "-1",
        chatId: "-1",
        updateId: 3,
        messageId: 3,
        uid: "u",
        name: "Alice",
        text: "买了一个新本子",
        ts: 3,
        kind: "user_message",
        mediaRefs: [],
        urls: [],
      },
    ],
    generateText: (async (input: Parameters<DiaryDependencies["generateText"]>[0]) => {
      request = JSON.stringify(input);
      return { text: "安全日记" };
    }) as DiaryDependencies["generateText"],
  });

  assert.equal(await f.service.generateDiaryForDate("2026-08-11"), "安全日记");
  assert.doesNotMatch(request, /幼小女孩性感/);
  assert.match(request, /今天吃了烤串/);
  assert.match(request, /买了一个新本子/);
  assert.deepEqual((f.records[0] as { removedMaterialIds: string[] }).removedMaterialIds, [
    "entry:0",
  ]);
});

test("sanitizes with DeepSeek after prohibited content and retries with safe material", async () => {
  let diaryAttempts = 0;
  let sanitizerCalls = 0;
  const requests: string[] = [];
  const prohibited = new APICallError({
    message: "Invalid JSON response",
    url: "https://example.test/chat/completions",
    requestBodyValues: {},
    statusCode: 200,
    responseBody: JSON.stringify({
      choices: [{ finish_reason: "content_filter: PROHIBITED_CONTENT", index: 0 }],
    }),
  });
  const f = diaryFixture({
    listActiveDiaryObservationsByDate: async () => [],
    getDiaryEntries: async () => [
      { ts: 1, content: "opaque risky material" },
      { ts: 2, content: "ordinary dinner discussion" },
    ],
    generateText: (async (input: Parameters<DiaryDependencies["generateText"]>[0]) => {
      if (!("messages" in input)) {
        sanitizerCalls++;
        return {
          text: '{"removeIds":["entry:0"],"categories":["sexual-minors"],"safeNotes":["Alice and Bob discussed dinner"]}',
        };
      }
      diaryAttempts++;
      requests.push(JSON.stringify(input));
      if (diaryAttempts === 1) throw prohibited;
      return { text: "过滤后日记" };
    }) as DiaryDependencies["generateText"],
  });

  assert.equal(await f.service.generateDiaryForDate("2026-08-11"), "过滤后日记");
  assert.equal(diaryAttempts, 2);
  assert.equal(sanitizerCalls, 1);
  assert.match(requests[0]!, /opaque risky material/);
  assert.doesNotMatch(requests[1]!, /opaque risky material/);
  assert.match(requests[1]!, /Alice and Bob discussed dinner/);
});

test("sanitizes when the provider returns a content-filter finish reason", async () => {
  let diaryAttempts = 0;
  let sanitizerCalls = 0;
  const requests: string[] = [];
  const f = diaryFixture({
    listActiveDiaryObservationsByDate: async () => [],
    getDiaryEntries: async () => [
      { ts: 1, content: "看看你的本子" },
      { ts: 2, content: "ordinary dinner discussion" },
    ],
    generateText: (async (input: Parameters<DiaryDependencies["generateText"]>[0]) => {
      if (!("messages" in input)) {
        sanitizerCalls++;
        return { text: '```json\n{"removeIds":[],"categories":["unknown"]}\n```' };
      }
      diaryAttempts++;
      requests.push(JSON.stringify(input));
      if (diaryAttempts === 1) {
        return {
          text: "",
          finishReason: "content-filter",
          rawFinishReason: "PROHIBITED_CONTENT",
        };
      }
      return { text: "第二次成功" };
    }) as unknown as DiaryDependencies["generateText"],
  });

  assert.equal(await f.service.generateDiaryForDate("2026-08-11"), "第二次成功");
  assert.equal(diaryAttempts, 2);
  assert.equal(sanitizerCalls, 1);
  assert.match(requests[0]!, /看看你的本子/);
  assert.doesNotMatch(requests[1]!, /看看你的本子/);
  assert.match(requests[1]!, /ordinary dinner discussion/);
});

test("does not repeat a successful model call when persistence fails", async () => {
  let generationCalls = 0;
  const preview = diaryFixture({
    generateText: (async () => {
      generationCalls++;
      return { text: "已经生成" };
    }) as unknown as DiaryDependencies["generateText"],
    appendDiaryGenerationRecord: async () => {
      throw new Error("record unavailable");
    },
  });
  assert.equal(await preview.service.generateDiaryForDate("2026-08-11"), "已经生成");
  assert.equal(generationCalls, 1);

  generationCalls = 0;
  const scheduled = diaryFixture({
    now: () =>
      ({
        hour: () => 1,
        minute: () => 0,
        subtract: () => ({ format: () => "2026-08-11" }),
      }) as unknown as ReturnType<DiaryDependencies["now"]>,
    generateText: (async (input: Parameters<DiaryDependencies["generateText"]>[0]) => {
      if (!("messages" in input)) return { text: "notice" };
      generationCalls++;
      return { text: "无法保存的日记" };
    }) as DiaryDependencies["generateText"],
    writeGeneratedDiary: async () => {
      throw new Error("database unavailable");
    },
  });
  await scheduled.service.checkAndGenerateDiary();
  await scheduled.service.checkAndGenerateDiary();
  assert.equal(generationCalls, 1);
});

test("terminal generation failure prevents later scheduled retries", async () => {
  let generationCalls = 0;
  const f = diaryFixture({
    hasTerminalDiaryGenerationFailure: async () => true,
    generateText: (async () => {
      generationCalls++;
      return { text: "should not run" };
    }) as unknown as DiaryDependencies["generateText"],
  });

  await f.service.checkAndGenerateDiary();
  await f.service.checkAndGenerateDiary();
  assert.equal(generationCalls, 0);
});

test("records the provider error detail from a failed API response", async () => {
  const providerError = new APICallError({
    message: "Bad Request",
    url: "https://example.test/chat/completions",
    requestBodyValues: {},
    statusCode: 400,
    responseBody: JSON.stringify([
      {
        error: {
          message: "User location is not supported for the API use.",
          status: "FAILED_PRECONDITION",
        },
      },
    ]),
  });
  const f = diaryFixture({
    generateText: (async () => {
      throw providerError;
    }) as unknown as DiaryDependencies["generateText"],
  });

  assert.equal(await f.service.generateDiaryForDate("2026-08-11"), null);
  assert.equal((f.records[0] as { attempts: number }).attempts, 3);
  assert.equal(
    (f.records[0] as { error: string }).error,
    "Bad Request: User location is not supported for the API use.",
  );
});

test("retries diary notification generation and group delivery", async () => {
  let notificationAttempts = 0;
  let sendAttempts = 0;
  const f = diaryFixture({
    generateText: (async (input: Parameters<DiaryDependencies["generateText"]>[0]) => {
      assert.equal(input.maxRetries, 0);
      if ("messages" in input) return { text: "日记正文" };
      notificationAttempts++;
      if (notificationAttempts === 1) throw new Error("Gemini unavailable");
      if (notificationAttempts === 2) return { text: " " };
      return { text: "导读成功" };
    }) as DiaryDependencies["generateText"],
  });
  f.service.initDiaryCallbacks({
    sendText: async () => {
      sendAttempts++;
      if (sendAttempts < 3) throw new Error("Telegram unavailable");
    },
    sendChannelText: async () => undefined,
    sendChannelPhoto: async () => undefined,
  });

  await f.service.checkAndGenerateDiary();
  for (let index = 0; index < 5 && sendAttempts < 3; index++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.equal(notificationAttempts, 3);
  assert.equal(sendAttempts, 3);
  assert.deepEqual(f.notificationDates, ["2026-08-09"]);
});

test("retries an unsent notification for an already persisted diary", async () => {
  let generationCalls = 0;
  const f = diaryFixture({
    getGeneratedDiary: async () => "已保存的日记",
    generateText: (async (input: Parameters<DiaryDependencies["generateText"]>[0]) => {
      if ("messages" in input) generationCalls++;
      return { text: "补发导读" };
    }) as DiaryDependencies["generateText"],
  });
  const notices: string[] = [];
  f.service.initDiaryCallbacks({
    sendText: async (text) => {
      notices.push(text);
    },
    sendChannelText: async () => undefined,
    sendChannelPhoto: async () => undefined,
  });

  await f.service.checkAndGenerateDiary();
  assert.equal(generationCalls, 0);
  assert.equal(notices.length, 1);
  assert.deepEqual(f.notificationDates, ["2026-08-09"]);
});

test("stopping the diary service aborts an in-flight notification model call", async () => {
  let observedSignal: AbortSignal | undefined;
  const f = diaryFixture({
    getGeneratedDiary: async () => "已保存的日记",
    generateText: ((input: Parameters<DiaryDependencies["generateText"]>[0]) => {
      observedSignal = input.abortSignal;
      return new Promise((_resolve, reject) => {
        input.abortSignal?.addEventListener("abort", () => reject(input.abortSignal?.reason), {
          once: true,
        });
      });
    }) as DiaryDependencies["generateText"],
  });
  f.service.initDiaryCallbacks({
    sendText: async () => undefined,
    sendChannelText: async () => undefined,
    sendChannelPhoto: async () => undefined,
  });

  const check = f.service.checkAndGenerateDiary();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(observedSignal);
  await f.service.stopDiaryService();
  await check;
  assert.equal(observedSignal.aborted, true);
});

test("time gate, catch-up order, no-material completion, and check lock are deterministic", async () => {
  let hour = 0;
  let release: (() => void) | undefined;
  const blocked = new Promise<void>((resolve) => (release = resolve));
  const checked: string[] = [];
  const f = diaryFixture({
    now: () =>
      ({
        hour: () => hour,
        minute: () => 1,
        subtract: (days: number) => ({ format: () => `day-${days}` }),
      }) as ReturnType<DiaryDependencies["now"]>,
    getGeneratedDiary: async (date) => {
      checked.push(date);
      if (date === "day-3") await blocked;
      return date === "day-3" ? "existing" : null;
    },
    listActiveDiaryObservationsByDate: async () => [],
    getDiaryEntries: async () => [],
    loadRuntimeEventsForLocalDate: async () => [],
  });
  await f.service.checkAndGenerateDiary();
  assert.deepEqual(checked, []);
  hour = 1;
  const first = f.service.checkAndGenerateDiary();
  await Promise.resolve();
  const second = f.service.checkAndGenerateDiary();
  release!();
  await Promise.all([first, second]);
  assert.deepEqual(checked, ["day-3", "day-2"]);
});

test("channel, GitHub, wordcloud failure, caption fallback, and notification are isolated", async () => {
  const channelText: string[] = [];
  const photos: unknown[] = [];
  const notices: string[] = [];
  const pushes: unknown[] = [];
  const f = diaryFixture({
    ensureWordcloudArtifactForDateWithRetry: async () => ({
      date: "2026-08-11",
      fileName: "wc.png",
      imagePath: "x",
      image: Buffer.from("png"),
      caption: "wc",
      messageCount: 1,
      wordCount: 1,
    }),
    pushDiaryToGithub: async (...args) => {
      pushes.push(args);
      return {
        owner: "owner",
        repo: "repo",
        path: "source/post.md",
        commitSha: "sha",
        previousSha: "old",
        branch: "main",
      };
    },
  });
  f.service.initDiaryCallbacks({
    sendText: async (text) => {
      notices.push(text);
    },
    sendChannelText: async (text) => {
      channelText.push(text);
    },
    sendChannelPhoto: async (photo, caption) => {
      photos.push([photo, caption]);
    },
  });
  await f.service.checkAndGenerateDiary();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(photos.length, 1);
  assert.equal(pushes.length, 1);
  assert.match(notices[0]!, /导读/);

  const failure = diaryFixture({
    ensureWordcloudArtifactForDateWithRetry: async () => {
      throw new Error("canvas");
    },
  });
  failure.service.initDiaryCallbacks({
    sendText: async () => undefined,
    sendChannelText: async (text) => {
      channelText.push(text);
    },
    sendChannelPhoto: async () => undefined,
  });
  await failure.service.checkAndGenerateDiary();
  assert.ok(channelText.length > 0);
});

test("long diaries send photo then text but omit an unconfirmed Pages link", async () => {
  const channelText: string[] = [];
  const notices: string[] = [];
  const captions: (string | undefined)[] = [];
  const f = diaryFixture({
    listActiveDiaryObservationsByDate: async (date) => (date === "2026-08-09" ? [observation] : []),
    generateText: (async (input: Parameters<DiaryDependencies["generateText"]>[0]) =>
      "messages" in input
        ? { text: "长".repeat(1_025) }
        : { text: "导读" }) as DiaryDependencies["generateText"],
    ensureWordcloudArtifactForDateWithRetry: async () => ({
      date: "2026-08-11",
      fileName: "wc.png",
      imagePath: "x",
      image: Buffer.from("png"),
      caption: "wc",
      messageCount: 1,
      wordCount: 1,
    }),
    pushDiaryToGithub: async () => ({
      owner: "owner",
      repo: "repo",
      path: "source/post.md",
      commitSha: "sha",
      previousSha: null,
      branch: "main",
    }),
    waitForGithubPagesPublish: async () => ({ ready: false, state: "pending", detail: "building" }),
  });
  f.service.initDiaryCallbacks({
    sendText: async (text) => {
      notices.push(text);
    },
    sendChannelText: async (text) => {
      channelText.push(text);
    },
    sendChannelPhoto: async (_photo, caption) => {
      captions.push(caption);
    },
  });
  await f.service.checkAndGenerateDiary();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(captions, [undefined]);
  assert.equal(channelText[0]?.length, 1_025);
  assert.doesNotMatch(notices[0]!, /github\.io/);
});

test("photo failure falls back to channel text and malformed repo omits diary URL", async () => {
  const channelText: string[] = [];
  const notices: string[] = [];
  const f = diaryFixture({
    config: {
      githubRepo: "invalid",
      githubToken: "test-token",
      tgDiaryChannelId: "-2",
      appTimezone: "Asia/Shanghai",
    } as DiaryDependencies["config"],
    ensureWordcloudArtifactForDateWithRetry: async () => ({
      date: "2026-08-11",
      fileName: "wc.png",
      imagePath: "x",
      image: Buffer.from("png"),
      caption: "wc",
      messageCount: 1,
      wordCount: 1,
    }),
  });
  f.service.initDiaryCallbacks({
    sendText: async (text) => {
      notices.push(text);
    },
    sendChannelText: async (text) => {
      channelText.push(text);
    },
    sendChannelPhoto: async () => {
      throw new Error("photo rejected");
    },
  });
  await f.service.checkAndGenerateDiary();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(channelText.length, 1);
  assert.match(notices[0]!, /日记已经整理好了/);
  assert.doesNotMatch(notices[0]!, /github\.io/);
});

test("secondary persistence, publishing, and notification failures are contained", async () => {
  const warnings: string[] = [];
  const f = diaryFixture({
    generateText: (async (input: Parameters<DiaryDependencies["generateText"]>[0]) => {
      if ("messages" in input) throw new Error("model down");
      return { text: "notice" };
    }) as DiaryDependencies["generateText"],
    appendDiaryGenerationRecord: async () => {
      throw new Error("record unavailable");
    },
    logger: {
      info: () => undefined,
      warn: (_data: unknown, message: string) => warnings.push(message),
      error: () => undefined,
    } as unknown as DiaryDependencies["logger"],
  });
  assert.equal(await f.service.generateDiaryForDate("2026-08-11"), null);
  assert.ok(warnings.some((message) => message.includes("failure record")));

  const publication = diaryFixture({
    pushDiaryToGithub: async () => {
      throw new Error("GitHub unavailable");
    },
    logger: {
      info: () => undefined,
      warn: (_data: unknown, message: string) => warnings.push(message),
      error: () => undefined,
    } as unknown as DiaryDependencies["logger"],
  });
  publication.service.initDiaryCallbacks({
    sendText: async () => {
      throw new Error("group unavailable");
    },
    sendChannelText: async () => undefined,
    sendChannelPhoto: async () => undefined,
  });
  await publication.service.checkAndGenerateDiary();
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(warnings.some((message) => message.includes("GitHub push")));
  assert.ok(warnings.some((message) => message.includes("notification delivery")));
});
