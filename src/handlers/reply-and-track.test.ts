import assert from "node:assert/strict";
import test from "node:test";
import { GrammyError } from "grammy";
import type { BotContext } from "./context.js";
import type { ReplyAndTrackDependencies } from "./reply-and-track.js";

const requiredEnv = {
  BOT_USERNAME: "test_bot",
  BOT_API_KEY: "test-token",
  TG_ADMIN_UID: "1",
  TG_GROUP_ID: "-1",
  DEEPSEEK_API_KEY: "test",
  TAVILY_API_KEY: "test",
  CF_AIG_TOKEN: "test",
  CF_ACCOUNT_ID: "test",
  DATABASE_BACKUP_PASSPHRASE: "correct horse battery staple",
};
Object.assign(process.env, requiredEnv);

const { createReplyAndTrack } = await import("./reply-and-track.js");

function fixture(reply: (...args: unknown[]) => Promise<unknown>) {
  const pushed: unknown[][] = [];
  const recorded: unknown[] = [];
  let touched = 0;
  const dependencies = {
    pushMessage: (...args: unknown[]) => pushed.push(args),
    recordBotMessages: async (input: unknown) => {
      recorded.push(input);
    },
    touchBotActivity: () => {
      touched++;
    },
    formatForTelegramHtml: (text: string) => `<b>${text}</b>`,
  } as unknown as ReplyAndTrackDependencies;
  return {
    run: createReplyAndTrack(dependencies),
    ctx: {
      reply: (...args: unknown[]) => {
        while (args.length && args.at(-1) === undefined) args.pop();
        return reply(...args);
      },
    } as unknown as BotContext,
    pushed,
    recorded,
    touched: () => touched,
    dependencies,
  };
}

test("sends HTML with reply target and tracks exactly once", async () => {
  const calls: unknown[][] = [];
  const setup = fixture(async (...args) => {
    calls.push(args);
  });
  assert.equal(await setup.run(setup.ctx, "**hello**", 7, true, "command_help"), true);
  assert.deepEqual(calls, [
    ["<b>**hello**</b>", { parse_mode: "HTML", reply_parameters: { message_id: 7 } }],
  ]);
  assert.equal(setup.pushed.length, 1);
  assert.equal(setup.recorded.length, 1);
  assert.equal(setup.touched(), 1);
  assert.equal(setup.pushed[0]?.[5], "command_help");
});

test("only delivered nighty/wake-up greeting text schedules supplementary voice", async () => {
  const scheduled: string[] = [];
  const setup = fixture(async () => undefined);
  const intents: unknown[] = [];
  setup.dependencies.scheduleGreetingVoice = (_ctx, text, intent) => {
    scheduled.push(text);
    intents.push(intent);
  };
  await setup.run(setup.ctx, "晚安安", 7, false, "command_nighty");
  const morning = "大哥哥终于醒啦，昨晚睡得好吗喵？";
  await setup.run(setup.ctx, morning, 8, true, "morning_greeting");
  await setup.run(setup.ctx, "普通消息", 9);
  assert.deepEqual(scheduled, ["晚安安", morning]);
  assert.deepEqual(intents, ["night", "morning"]);
  const failed = fixture(async () => {
    throw new Error("network");
  });
  failed.dependencies.scheduleGreetingVoice = () => assert.fail("undelivered greeting");
  assert.equal(await failed.run(failed.ctx, "晚安安", 7, false, "command_nighty"), false);
});
test("falls back from rejected HTML to plain text", async () => {
  const calls: unknown[][] = [];
  const setup = fixture(async (...args) => {
    calls.push(args);
    if (calls.length === 1)
      throw new GrammyError(
        "Bad Request",
        { ok: false, error_code: 400, description: "Bad Request: can't parse entities" },
        "sendMessage",
        {},
      );
  });
  await setup.run(setup.ctx, "hello", 7, true);
  assert.deepEqual(calls, [
    ["<b>hello</b>", { parse_mode: "HTML", reply_parameters: { message_id: 7 } }],
    ["hello", { reply_parameters: { message_id: 7 } }],
  ]);
  assert.equal(setup.pushed.length, 1);
});

test("ambiguous delivery failures never trigger plain-text resend, including after removing a missing target", async () => {
  for (const missingTarget of [false, true]) {
    const calls: unknown[][] = [];
    const setup = fixture(async (...args) => {
      calls.push(args);
      if (missingTarget && calls.length === 1) throw new Error("message to be replied not found");
      throw new Error("network response lost after delivery");
    });
    assert.equal(await setup.run(setup.ctx, "hello", 9, true), false);
    assert.equal(calls.length, missingTarget ? 2 : 1);
    assert.ok(calls.every((args) => (args[1] as { parse_mode: string }).parse_mode === "HTML"));
    assert.equal(setup.pushed.length, 0);
    assert.equal(setup.touched(), 0);
  }
});

test("retries missing HTML reply target without target", async () => {
  const calls: unknown[][] = [];
  const setup = fixture(async (...args) => {
    calls.push(args);
    if (calls.length === 1) throw new Error("Bad Request: message to be replied not found");
  });
  await setup.run(setup.ctx, "hello", 9, true);
  assert.deepEqual(calls[1], ["<b>hello</b>", { parse_mode: "HTML" }]);
  assert.equal(setup.pushed.length, 1);
});

test("retries missing plain target and does not track an undelivered reply", async (t) => {
  await t.test("retry succeeds", async () => {
    const calls: unknown[][] = [];
    const setup = fixture(async (...args) => {
      calls.push(args);
      if (calls.length === 1) throw new Error("message to be replied not found");
    });
    await setup.run(setup.ctx, "hello", 9);
    assert.deepEqual(calls, [["hello", { reply_parameters: { message_id: 9 } }], ["hello"]]);
    assert.equal(setup.touched(), 1);
  });
  await t.test("retry fails", async () => {
    const setup = fixture(async () => {
      throw new Error("message to be replied not found");
    });
    await setup.run(setup.ctx, "hello", 9);
    assert.equal(setup.pushed.length, 0);
    assert.equal(setup.touched(), 0);
  });
});

test("plain reply without target uses empty options", async () => {
  const calls: unknown[][] = [];
  const setup = fixture(async (...args) => calls.push(args));
  await setup.run(setup.ctx, "hello");
  assert.deepEqual(calls, [["hello", {}]]);
});
