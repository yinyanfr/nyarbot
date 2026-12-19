import type { Api, Bot } from "grammy";
import config from "../configs/env.js";
import type { BotContext } from "./context.js";
import type { RuntimeEventRecord } from "../services/persistence.js";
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
  type RuleSource,
} from "../services/bot-rules.js";

export const RULE_CONFIRMATION =
  /^(?:请)?(?:加入|写入|存入|保存到)(?:猫的|你的)?(?:长期|长久)(?:记忆|规则)[。！!]*$/u;

/** Only call with the authenticated, non-forwarded current Telegram message. */
export async function saveExplicitRuleRequest(
  api: Api,
  source: RuleSource,
  botUsername: string,
  signal?: AbortSignal,
): Promise<string | null> {
  if (source.uid !== config.tgAdminUid) return null;
  let text = source.text.trim();
  const mention = /^@(\w+)\s+/u.exec(text);
  if (mention) {
    if (mention[1]?.toLowerCase() !== botUsername.toLowerCase()) return null;
    text = text.slice(mention[0].length);
  }
  const request =
    /^(?:请)?(?:加入|写入|存入|保存到)(?:猫的|你的)?(规则|长期规则|长久规则|长期记忆|长久记忆)[，,:：\s]+([\s\S]+)$/u.exec(
      text,
    );
  if (!request) return null;
  const content = request[2]!.trim();
  const persona =
    /^(?:猫猫?|你|机器人)(?:的)?(?:主人|身份|名字|自称|称呼|口癖|人设|角色|设定)/u.test(content);
  const behavior = /^(?:猫猫?|你)[，, ]*(?:以后|今后)?(?:不要|别再|不许|禁止|请勿)/u.test(content);
  // Ordinary user facts and bot experiences must not become authorized settings.
  if (request[1]!.endsWith("记忆") && !persona && !behavior) return null;
  signal?.throwIfAborted();
  let rule: BotRule;
  try {
    const ownerIsSpeaker = /^(?:猫|你)的主人是我[。！!]*$/u.test(content);
    rule = proposeBotRule(source, {
      content: ownerIsSpeaker ? `猫的主人是 Telegram 用户 ${source.uid}。` : content,
      quote: content,
      reason: "管理员在当前消息明确要求保存长期规则或角色设定",
      category: persona ? "persona" : "general",
      ...(ownerIsSpeaker ? { key: "persona.owner", operation: "override" as const } : {}),
    });
  } catch (err) {
    return `长期规则未保存：${err instanceof Error ? err.message : "保存失败"}。`;
  }
  try {
    await notifyActiveRule(api, rule, signal);
  } catch (err) {
    signal?.throwIfAborted();
    logger.warn({ err, ruleId: rule.id }, "explicit rule notification failed");
    return "长期规则已保存并生效，但管理员私聊通知失败；可用 /longmemory 查看和撤销。";
  }
  signal?.throwIfAborted();
  return "长期规则已保存并生效，可用 /longmemory 查看和撤销。";
}

/** Resolve a short confirmation only against the immediately preceding direct exchange. */
export async function confirmRuleFollowup(
  api: Api,
  events: RuntimeEventRecord[],
  messageId: number,
  botId: string,
  signal?: AbortSignal,
): Promise<string> {
  const clarify = "没能确认要保存的规则喵，请把对猫的要求和「加入长期记忆」写在同一条消息里。";
  const currentIndex = events.findLastIndex(
    (event) => event.messageId === messageId && event.chatId === config.tgGroupId,
  );
  const current = events[currentIndex];
  if (
    current?.messageId !== messageId ||
    current.chatId !== config.tgGroupId ||
    current.uid !== config.tgAdminUid ||
    current.kind !== "user_message" ||
    !current.sourceEligible ||
    !RULE_CONFIRMATION.test(current.sourceText?.trim() ?? "") ||
    current.ignoredReason ||
    current.replyTo?.uid !== botId ||
    !current.replyTo.messageId
  )
    return clarify;
  const previousIndex = events
    .slice(0, currentIndex)
    .findLastIndex((event) => event.kind !== "bot_message");
  const previous = events[previousIndex];
  if (
    !previous ||
    previous.kind !== "user_message" ||
    previous.uid !== current.uid ||
    previous.chatId !== current.chatId ||
    !previous.sourceEligible ||
    previous.ignoredReason ||
    !previous.messageId ||
    previous.messageId >= current.replyTo.messageId ||
    previous.replyTo?.uid !== botId ||
    current.ts - previous.ts > 120_000 ||
    !events
      .slice(previousIndex + 1, currentIndex)
      .some(
        (event) =>
          event.chatId === current.chatId &&
          event.uid === "bot" &&
          event.messageId === current.replyTo?.messageId &&
          event.replyTo?.messageId === previous.messageId &&
          event.replyTo?.uid === previous.uid,
      )
  )
    return clarify;
  const text = previous.sourceText?.trim();
  if (
    !text ||
    text.length > 300 ||
    !/^(?:猫猫?|你)[，, ]*(?:以后|今后)?(?:不要|别再|不许|禁止|请勿)/u.test(text)
  )
    return clarify;
  signal?.throwIfAborted();
  let rule: BotRule;
  try {
    const existing = listBotRules().find(
      (item) =>
        item.source_chat === previous.chatId &&
        item.source_uid === previous.uid &&
        item.source_message === previous.messageId,
    );
    rule =
      existing ??
      proposeBotRule(
        { uid: previous.uid, chatId: previous.chatId, messageId: previous.messageId, text },
        { content: text, quote: text, reason: `管理员在消息 ${messageId} 明确确认加入长期记忆` },
      );
  } catch (err) {
    logger.warn({ err, messageId }, "rule follow-up save failed");
    return "长期规则保存失败喵，请用 /longmemory 检查已有规则。";
  }
  try {
    await notifyActiveRule(api, rule, signal);
  } catch (err) {
    logger.warn({ err, ruleId: rule.id }, "active rule DM failed");
    return "长期规则已生效，但私聊通知失败，可用 /longmemory 查看。";
  }
  return "已加入猫的长期规则并生效喵。";
}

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
