import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Bot } from "grammy";
import { initDatabase, closeDatabase } from "../services/database.js";
import config from "../configs/env.js";
import { listBotRules, proposeBotRule } from "../services/bot-rules.js";
import { notifyActiveRule, notifyRuleCandidate, setupBotRuleHandlers } from "./bot-rules.js";

beforeEach(() => initDatabase(":memory:"));
afterEach(() => closeDatabase());

function fixture() {
  const bot = new Bot("test-token", {
    botInfo: {
      id: 100,
      is_bot: true,
      first_name: "bot",
      username: "test_bot",
      can_join_groups: true,
      can_read_all_group_messages: true,
      supports_inline_queries: false,
      can_manage_bots: false,
      can_connect_to_business: false,
      has_main_web_app: false,
      has_topics_enabled: false,
      allows_users_to_create_topics: false,
    },
  });
  const calls: { method: string; payload: Record<string, unknown> }[] = [];
  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    return {
      ok: true,
      result: {
        message_id: calls.length,
        date: 1,
        chat: { id: Number(config.tgAdminUid), type: "private" },
      },
    } as never;
  });
  setupBotRuleHandlers(bot);
  const callback = (
    data: string,
    uid = Number(config.tgAdminUid),
    chatType: "private" | "supergroup" = "private",
  ) =>
    bot.handleUpdate({
      update_id: 1,
      callback_query: {
        id: "cb",
        from: { id: uid, is_bot: false, first_name: "user" },
        chat_instance: "chat",
        data,
        message: {
          message_id: 1,
          date: 1,
          text: "candidate",
          chat:
            chatType === "private"
              ? { id: Number(config.tgAdminUid), type: "private", first_name: "admin" }
              : { id: Number(config.tgAdminUid), type: "supergroup", title: "test" },
        },
      },
    });
  return { bot, calls, callback };
}

test("approval uses authenticated private callbacks, sends active notification and undo is idempotent", async () => {
  const f = fixture();
  const rule = proposeBotRule(
    { uid: "2", chatId: config.tgGroupId, messageId: 1, text: "先验证版本" },
    { content: "先验证版本", reason: "通用纠正", quote: "先验证版本" },
  );
  await notifyRuleCandidate(f.bot.api, rule);
  assert.match(JSON.stringify(f.calls), /rule:y:/);
  await f.callback(`rule:y:${rule.id}`, 2);
  await f.callback(`rule:y:${rule.id}`, Number(config.tgAdminUid), "supergroup");
  assert.equal(listBotRules().length, 0);
  await f.callback(`rule:y:${rule.id}`);
  assert.equal(listBotRules().length, 1);
  assert.match(JSON.stringify(f.calls), /长期记忆已生效/);
  assert.match(JSON.stringify(f.calls), /rule:u:/);
  const notices = f.calls.filter((c) => c.method === "sendMessage").length;
  await f.callback(`rule:y:${rule.id}`);
  assert.equal(f.calls.filter((c) => c.method === "sendMessage").length, notices);
  await f.callback(`rule:u:${rule.id}`);
  await f.callback(`rule:u:${rule.id}`);
  assert.equal(listBotRules().length, 0);
});

test("admin direct additions notify with undo; longmemory lists rules without invoking an LLM", async () => {
  const f = fixture();
  const rule = proposeBotRule(
    { uid: config.tgAdminUid, chatId: config.tgGroupId, messageId: 1, text: "自称猫" },
    { content: "自称猫", reason: "设定", quote: "自称猫", category: "persona" },
  );
  await notifyActiveRule(f.bot.api, rule);
  await f.bot.handleUpdate({
    update_id: 2,
    message: {
      message_id: 2,
      date: 1,
      chat: { id: Number(config.tgAdminUid), type: "private", first_name: "admin" },
      from: { id: Number(config.tgAdminUid), is_bot: false, first_name: "admin" },
      text: "/longmemory",
      entities: [{ type: "bot_command", offset: 0, length: 11 }],
    },
  });
  assert.ok(f.calls.some((c) => String(c.payload.text).includes(rule.id)));
  assert.ok(f.calls.some((c) => JSON.stringify(c.payload).includes(`rule:u:${rule.id}`)));
});

test("ruleadd activates an existing candidate and sends its undo notification once", async () => {
  const f = fixture();
  const content = "先联网核实";
  const pending = proposeBotRule(
    { uid: "2", chatId: config.tgGroupId, messageId: 1, text: content },
    { content, reason: "通用纠正", quote: content },
  );
  for (const updateId of [2, 3]) {
    await f.bot.handleUpdate({
      update_id: updateId,
      message: {
        message_id: updateId,
        date: 1,
        chat: { id: Number(config.tgAdminUid), type: "private", first_name: "admin" },
        from: { id: Number(config.tgAdminUid), is_bot: false, first_name: "admin" },
        text: `/ruleadd ${content}`,
        entities: [{ type: "bot_command", offset: 0, length: 8 }],
      },
    });
  }
  assert.equal(listBotRules()[0]?.id, pending.id);
  assert.equal(listBotRules("pending").length, 0);
  assert.equal(f.calls.filter((c) => String(c.payload.text).includes("长期记忆已生效")).length, 1);
  assert.ok(f.calls.some((c) => JSON.stringify(c.payload).includes(`rule:u:${pending.id}`)));
});
