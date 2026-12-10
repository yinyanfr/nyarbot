import type { Api, Bot } from "grammy";
import config from "../configs/env.js";
import type { BotContext } from "./context.js";
import { splitTelegramText } from "../libs/format-telegram.js";
import { telegramSignal, withTimeout } from "../libs/abort.js";
import { logger } from "../libs/logger.js";
import {
  decideBotRule,
  listBotRules,
  markRuleNotified,
  markActiveRuleNotified,
  retractBotRule,
  proposeBotRule,
  type BotRule,
} from "../services/bot-rules.js";

export async function notifyRuleCandidate(
  api: Api,
  rule: BotRule,
  signal?: AbortSignal,
): Promise<void> {
  if (rule.status !== "pending" || rule.notified_message) return;
  const previous = rule.supersedes_id
    ? listBotRules().find((r) => r.id === rule.supersedes_id)
    : undefined;
  const message = await api.sendMessage(
    config.tgAdminUid,
    `长久规则候选（批准前不生效）\n提议用户：${rule.source_uid}\n原话：${rule.source_quote}\n规则：${rule.content}\n理由：${rule.reason}` +
      (previous ? `\n替换旧规则：${previous.content}` : "") +
      `\n来源：${rule.source_chat} / ${rule.source_message}`,
    {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "批准", callback_data: `rule:y:${rule.id}` },
            { text: "拒绝", callback_data: `rule:n:${rule.id}` },
          ],
        ],
      },
    },
    telegramSignal(withTimeout(signal, 20_000)),
  );
  markRuleNotified(rule.id, message.message_id);
}

export async function notifyActiveRule(
  api: Api,
  rule: BotRule,
  signal?: AbortSignal,
): Promise<void> {
  if (rule.status !== "active" || rule.active_notification) return;
  const message = await api.sendMessage(
    config.tgAdminUid,
    `长期记忆已生效${rule.category === "persona" ? "（角色设定）" : ""}\n${rule.content}\n理由：${rule.reason}\nID：${rule.id}\n撤销后不再加入后续请求。`,
    {
      reply_markup: {
        inline_keyboard: [[{ text: "撤销这条记忆", callback_data: `rule:u:${rule.id}` }]],
      },
    },
    telegramSignal(withTimeout(signal, 20_000)),
  );
  markActiveRuleNotified(rule.id, message.message_id);
}

export function setupBotRuleHandlers(bot: Bot<BotContext>): void {
  bot.callbackQuery(/^rule:([ynu]):([a-f0-9-]{36})$/, async (ctx) => {
    if (
      String(ctx.from.id) !== config.tgAdminUid ||
      ctx.chat?.type !== "private" ||
      String(ctx.chat.id) !== config.tgAdminUid
    ) {
      await ctx.answerCallbackQuery({ text: "仅管理员可在私聊中审核", show_alert: true });
      return;
    }
    let changed: boolean;
    try {
      changed =
        ctx.match[1] === "u"
          ? retractBotRule(ctx.match[2]!, String(ctx.from.id))
          : decideBotRule(ctx.match[2]!, ctx.match[1] === "y", String(ctx.from.id));
    } catch (err) {
      await ctx.answerCallbackQuery({
        text: err instanceof Error ? err.message : "审核失败",
        show_alert: true,
      });
      return;
    }
    await ctx.answerCallbackQuery({
      text: changed
        ? ctx.match[1] === "u"
          ? "已撤销"
          : ctx.match[1] === "y"
            ? "已批准"
            : "已拒绝"
        : "已处理或不存在",
    });
    try {
      if (ctx.match[1] === "y") {
        const active = listBotRules().find((r) => r.id === ctx.match[2]);
        if (active) await notifyActiveRule(ctx.api, active);
      }
      await ctx.editMessageReplyMarkup({ reply_markup: { inline_keyboard: [] } });
    } catch (err) {
      logger.warn({ err, ruleId: ctx.match[2] }, "rule decision applied but notification failed");
      await ctx.reply(
        "长期记忆操作已处理，但通知或按钮更新失败；请用 /longmemory 查看和恢复通知。",
      );
    }
  });
  bot.command(["longmemory", "rules", "ruleforget", "ruleadd"], async (ctx) => {
    if (String(ctx.from?.id) !== config.tgAdminUid || ctx.chat.type !== "private") return;
    if (ctx.msg.text?.startsWith("/ruleforget")) {
      await ctx.reply(
        retractBotRule(ctx.match.trim(), config.tgAdminUid) ? "已撤销" : "未找到有效规则",
      );
      return;
    }
    if (ctx.msg.text?.startsWith("/ruleadd")) {
      try {
        const text = ctx.match.trim();
        const rule = proposeBotRule(
          {
            uid: config.tgAdminUid,
            chatId: String(ctx.chat.id),
            messageId: ctx.msg.message_id,
            text,
          },
          { content: text, quote: text, reason: "管理员私聊命令" },
        );
        await notifyActiveRule(ctx.api, rule);
        await ctx.reply("长期规则已保存");
      } catch (err) {
        await ctx.reply(err instanceof Error ? err.message : "保存失败");
      }
      return;
    }
    const active = listBotRules();
    for (const part of splitTelegramText(
      active.length ? active.map((r) => `${r.id}\n${r.content}`).join("\n\n") : "暂无长期记忆",
    ))
      await ctx.reply(part);
    for (const rule of active.filter((r) => !r.active_notification))
      await notifyActiveRule(ctx.api, rule);
    for (const rule of listBotRules("pending")) {
      // /rules is also a deterministic recovery path if initial DM delivery failed.
      await notifyRuleCandidate(ctx.api, { ...rule, notified_message: null });
    }
  });
}
