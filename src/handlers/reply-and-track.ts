import type { BotContext } from "./context.js";
import config from "../configs/env.js";
import { pushMessage, type HistoryEntryKind } from "../libs/conversation-buffer.js";
import { touchBotActivity } from "../libs/proactive.js";
import { logger } from "../libs/logger.js";
import { MAX_BUFFER_TEXT } from "./constants.js";
import { formatForTelegramHtml } from "../libs/format-telegram.js";
import { groupRuntime } from "../libs/group-runtime.js";
import { telegramSignal } from "../libs/abort.js";
import { InputFile } from "grammy";
import { voiceService, type GreetingKind } from "../libs/voice.js";
import { isTelegramHtmlParseError } from "../libs/telegram-errors.js";

function isReplyTargetMissingError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return message.includes("message to be replied not found");
}

/**
 * Reply to the current message, push the reply into the group buffer so that
 * later AI calls and the proactive checker have full context, and reset the
 * proactive cooldown. Centralizing these three steps prevents the common bug
 * of forgetting one of them in an early-return branch.
 *
 * When `formatMarkdown` is true, the text is converted from Markdown to
 * Telegram HTML and sent with parse_mode "HTML". If Telegram rejects the
 * formatted version (e.g. malformed tags), it falls back to plain text.
 * Returns true only after a confirmed send; ambiguous failures are not resent.
 */
export interface ReplyAndTrackDependencies {
  pushMessage: typeof pushMessage;
  recordBotMessages: typeof groupRuntime.recordBotMessages;
  touchBotActivity: typeof touchBotActivity;
  formatForTelegramHtml: typeof formatForTelegramHtml;
  scheduleGreetingVoice?: (ctx: BotContext, text: string, kind: GreetingKind) => void;
}

export function createReplyAndTrack(dependencies: ReplyAndTrackDependencies) {
  return async function replyAndTrack(
    ctx: BotContext,
    text: string,
    replyToMessageId?: number,
    formatMarkdown = false,
    kind: HistoryEntryKind = "normal",
    signal?: AbortSignal,
  ): Promise<boolean> {
    const push = () => {
      dependencies.pushMessage(
        config.tgGroupId,
        "bot",
        config.botUsername,
        text.slice(0, MAX_BUFFER_TEXT),
        undefined,
        kind,
      );
      dependencies
        .recordBotMessages({ messages: [text], kind: "bot_message" })
        .catch((err: unknown) => {
          logger.warn({ err }, "replyAndTrack: runtime bot event persist failed");
        });
      dependencies.touchBotActivity();
      if (kind === "command_nighty" || kind === "morning_greeting") {
        dependencies.scheduleGreetingVoice?.(
          ctx,
          text,
          kind === "command_nighty" ? "night" : "morning",
        );
      }
    };

    if (formatMarkdown) {
      const formatted = dependencies.formatForTelegramHtml(text);
      try {
        const htmlOpts: Record<string, unknown> = { parse_mode: "HTML" };
        if (replyToMessageId !== undefined) {
          htmlOpts.reply_parameters = { message_id: replyToMessageId };
        }
        await ctx.reply(formatted, htmlOpts, telegramSignal(signal));
        push();
        return true;
      } catch (err) {
        if (isReplyTargetMissingError(err) && replyToMessageId !== undefined) {
          logger.info(
            { replyToMessageId },
            "replyAndTrack: reply target missing, retrying without reply",
          );
          try {
            await ctx.reply(formatted, { parse_mode: "HTML" }, telegramSignal(signal));
            push();
            return true;
          } catch (retryErr) {
            if (!isTelegramHtmlParseError(retryErr)) {
              logger.warn({ err: retryErr }, "replyAndTrack: HTML delivery unconfirmed");
              return false;
            }
            replyToMessageId = undefined;
            logger.warn(
              { err: retryErr },
              "replyAndTrack: HTML send without reply failed, falling back to plain text",
            );
          }
        } else {
          if (!isTelegramHtmlParseError(err)) {
            logger.warn({ err }, "replyAndTrack: HTML delivery unconfirmed");
            return false;
          }
          logger.warn({ err }, "replyAndTrack: HTML reply failed, falling back to plain text");
        }
      }
    }

    try {
      const opts: Record<string, unknown> = {};
      if (replyToMessageId !== undefined) {
        opts.reply_parameters = { message_id: replyToMessageId };
      }
      signal?.throwIfAborted();
      await ctx.reply(text, opts, telegramSignal(signal));
    } catch (err) {
      if (isReplyTargetMissingError(err) && replyToMessageId !== undefined) {
        logger.info(
          { replyToMessageId },
          "replyAndTrack: plain-text reply target missing, retrying without reply",
        );
        try {
          await ctx.reply(text, undefined, telegramSignal(signal));
        } catch (retryErr) {
          logger.warn({ err: retryErr }, "replyAndTrack: plain-text send without reply failed");
          return false;
        }
      } else {
        logger.warn({ err }, "replyAndTrack: reply failed");
        return false;
      }
    }
    push();
    return true;
  };
}

export const replyAndTrack = createReplyAndTrack({
  pushMessage,
  recordBotMessages: groupRuntime.recordBotMessages.bind(groupRuntime),
  touchBotActivity,
  formatForTelegramHtml,
  scheduleGreetingVoice: (ctx, text, greeting) => {
    if (!config.aivisSpeechUrl || ctx.chatId?.toString() !== config.tgGroupId) return;
    groupRuntime.scheduleCommandTurn({
      label: `greeting-voice:${ctx.msgId ?? "unknown"}`,
      async execute(signal) {
        const marker = await voiceService.dispatch({
          greeting,
          ...(ctx.from ? { recipientKey: String(ctx.from.id) } : {}),
          requested: true,
          messages: [text],
          signal,
          send: async ({ data, duration }, voiceSignal) => {
            await ctx.api.sendVoice(
              ctx.chatId!,
              new InputFile(data, "voice.ogg"),
              { duration },
              telegramSignal(voiceSignal),
            );
          },
        });
        if (!marker) return;
        pushMessage(config.tgGroupId, "bot", config.botUsername, marker);
        await groupRuntime.recordBotMessages({ messages: [marker] });
        touchBotActivity();
      },
    });
  },
});
