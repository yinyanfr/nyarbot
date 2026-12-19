import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { Bot } from "grammy";
import { initDatabase, closeDatabase } from "../services/database.js";
import config from "../configs/env.js";
import { listBotRules, proposeBotRule } from "../services/bot-rules.js";
import { resetKnowledgeGeneration } from "../services/knowledge.js";
import {
  confirmRuleFollowup,
  saveExplicitRuleRequest,
  notifyActiveRule,
  notifyRuleCandidate,
  setupBotRuleHandlers,
} from "./bot-rules.js";
import type { RuntimeEventRecord } from "../services/persistence.js";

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

test("explicit admin owner requests persist before acknowledgement, survive reset and deduplicate", async () => {
  const { bot, calls } = fixture();
  for (const command of ["加入长期记忆", "加入规则"]) {
    const text = `@test_bot ${command}，猫的主人是我`;
    const answer = await saveExplicitRuleRequest(
      bot.api,
      { uid: config.tgAdminUid, chatId: config.tgGroupId, messageId: 10, text },
      "test_bot",
    );
    assert.match(answer!, /已保存并生效/);
    const rules = listBotRules();
    assert.equal(rules.length, 1);
    assert.equal(rules[0]?.category, "persona");
    assert.equal(rules[0]?.setting_key, "persona.owner");
    assert.equal(rules[0]?.operation, "override");
    assert.equal(rules[0]?.content, `猫的主人是 Telegram 用户 ${config.tgAdminUid}。`);
    resetKnowledgeGeneration();
    assert.equal(listBotRules().length, 1);
  }
  assert.equal(calls.filter((call) => call.method === "sendMessage").length, 1);
});

test("explicit rule parsing excludes ordinary memories, quotes, negation and non-admins", async () => {
  const { bot } = fixture();
  for (const text of [
    "加入长期记忆，我喜欢喝茶",
    "加入长期记忆，猫昨天读完了一本书",
    "不要加入规则，猫的主人是我",
    "他说「加入规则，猫的主人是我」",
    "@other_bot 加入规则，猫的主人是我",
    "加入长期记忆",
  ]) {
    assert.equal(
      await saveExplicitRuleRequest(
        bot.api,
        { uid: config.tgAdminUid, chatId: config.tgGroupId, messageId: 10, text },
        "test_bot",
      ),
      null,
    );
  }
  assert.equal(
    await saveExplicitRuleRequest(
      bot.api,
      { uid: "other", chatId: config.tgGroupId, messageId: 10, text: "加入规则，猫的主人是我" },
      "test_bot",
    ),
    null,
  );
  assert.equal(listBotRules().length, 0);
});

test("explicit writes report validation failures and respect cancellation", async () => {
  const { bot } = fixture();
  const source = {
    uid: config.tgAdminUid,
    chatId: config.tgGroupId,
    messageId: 10,
    text: `加入规则，${"长".repeat(301)}`,
  };
  assert.match((await saveExplicitRuleRequest(bot.api, source, "test_bot"))!, /未保存/);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    saveExplicitRuleRequest(
      bot.api,
      { ...source, text: "加入规则，猫的主人是我" },
      "test_bot",
      controller.signal,
    ),
    { name: "AbortError" },
  );
  assert.equal(listBotRules().length, 0);
});

test("explicit behavior rules persist and notification failure never implies write failure", async () => {
  const { bot } = fixture();
  bot.api.config.use(() => {
    throw new Error("Telegram unavailable");
  });
  const answer = await saveExplicitRuleRequest(
    bot.api,
    {
      uid: config.tgAdminUid,
      chatId: config.tgGroupId,
      messageId: 10,
      text: "加入长期记忆，猫不要一直催睡觉",
    },
    "test_bot",
  );
  assert.match(answer!, /已保存并生效.*通知失败/);
  assert.equal(listBotRules()[0]?.category, "general");
});

test("admin confirmation requires a recent direct correction and matching bot acknowledgement", async () => {
  const { bot, calls } = fixture();
  const original: RuntimeEventRecord = {
    chatId: config.tgGroupId,
    messageId: 10,
    uid: config.tgAdminUid,
    name: "admin",
    kind: "user_message",
    text: "[回复] 猫不要一直催睡觉了",
    sourceText: "猫不要一直催睡觉了",
    sourceEligible: true,
    replyTo: { uid: "100", name: "bot" },
    ts: 1,
    mediaRefs: [],
    urls: [],
  };
  const reply = {
    ...original,
    kind: "bot_message",
    uid: "bot",
    messageId: 11,
    replyTo: { uid: config.tgAdminUid, name: "admin", messageId: 10 },
    text: "**不催了喵**",
    ts: 2,
  } satisfies RuntimeEventRecord;
  const confirm = {
    ...original,
    messageId: 12,
    sourceText: "加入长期记忆",
    ts: 30001,
    replyTo: { uid: "100", name: "bot", messageId: 11, text: "不催了喵" },
  };
  for (const events of [
    [{ ...original, uid: "other" }, reply, confirm],
    [{ ...original, sourceEligible: false }, reply, confirm],
    [original, reply, { ...confirm, ts: 150000 }],
    [original, reply, { ...confirm, sourceText: "不要加入长期记忆" }],
    [original, { ...reply, messageId: 15 }, confirm],
    [original, { ...reply, replyTo: { ...reply.replyTo, messageId: 8 } }, confirm],
    [original, reply, { ...original, uid: "other", messageId: 13 }, confirm],
    [original, reply, { ...confirm, uid: "other" }],
  ]) {
    assert.match(await confirmRuleFollowup(bot.api, events, 12, "100"), /没能确认/);
  }
  assert.equal(listBotRules().length, 0);
  const later = { ...original, uid: "other", messageId: 13, ts: 32000 };
  assert.match(
    await confirmRuleFollowup(bot.api, [original, reply, confirm, later], 12, "100"),
    /生效/,
  );
  assert.equal(listBotRules()[0]?.source_message, 10);
  assert.equal(listBotRules()[0]?.content, original.sourceText);
  assert.equal(calls.length, 1);

  const second = { ...original, messageId: 20, sourceText: "猫不要一直催大家睡觉了" };
  const saved = proposeBotRule(
    { ...second, text: second.sourceText },
    { content: "不要催群友睡觉", reason: "管理员要求", quote: second.sourceText },
  );
  const secondReply = { ...reply, messageId: 21, replyTo: { ...reply.replyTo, messageId: 20 } };
  const secondConfirm = {
    ...confirm,
    messageId: 22,
    replyTo: { ...confirm.replyTo, messageId: 21 },
  };
  assert.match(
    await confirmRuleFollowup(bot.api, [second, secondReply, secondConfirm], 22, "100"),
    /生效/,
  );
  assert.deepEqual(
    listBotRules()
      .filter((r) => r.source_message === 20)
      .map((r) => r.id),
    [saved.id],
  );
});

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
