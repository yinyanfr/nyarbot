import { readFile } from "node:fs/promises";
import { z } from "zod/v4";
import { containsTwitterStatusUrl, probeGate, generateAiTurn, type RichMediaRef } from "./ai.js";
import { createTelegramFileAccess } from "./telegram-files.js";
import {
  getHistory,
  pushMessage,
  formatHistoryAsContext,
  type HistoryEntry,
} from "./conversation-buffer.js";
import { logger } from "./logger.js";
import config from "../configs/env.js";
import { MAX_BUFFER_TEXT } from "../handlers/constants.js";
import { getStickerEmojiByFileId } from "./stickers.js";
import { groupRuntime } from "./group-runtime.js";
import { voiceService, type VoiceAudio } from "./voice.js";

const proactiveConfigOverrides = z
  .strictObject({
    proactiveCheckIntervalMs: z.int().min(1_000).max(2_147_483_647),
    proactiveWindowMs: z.int().positive(),
    proactiveMediumMessageThreshold: z.int().positive(),
    proactiveHighMessageThreshold: z.int().positive(),
    proactiveCooldownLowMs: z.int().nonnegative(),
    proactiveCooldownMediumMs: z.int().nonnegative(),
    proactiveCooldownHighMs: z.int().nonnegative(),
  })
  .partial();

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface ProactiveHealthSnapshot {
  readonly running: boolean;
  readonly scheduled: boolean;
  readonly stopped: boolean;
  readonly consecutiveFailures: number;
  readonly lastCheckAt: number | null;
  readonly lastSuccessAt: number | null;
  readonly lastFailureAt: number | null;
  readonly lastError: string | null;
}

// ---------------------------------------------------------------------------
// Callback interface for sending messages to Telegram
// ---------------------------------------------------------------------------

export interface ProactiveCallbacks {
  /** Send a text message to the group (formatting applied by caller). */
  sendText: (text: string, signal?: AbortSignal) => Promise<boolean>;
  /** Send a sticker by its Telegram file_id. */
  sendSticker: (stickerFileId: string, signal?: AbortSignal) => Promise<boolean>;
  sendVoice?: (audio: VoiceAudio, signal: AbortSignal) => Promise<void>;
  /** Send a chat action indicator (e.g. "typing"). */
  sendChatAction: (
    action:
      | "typing"
      | "upload_photo"
      | "record_video"
      | "upload_video"
      | "record_voice"
      | "upload_voice"
      | "upload_document"
      | "choose_sticker"
      | "find_location"
      | "record_video_note"
      | "upload_video_note",
    signal?: AbortSignal,
  ) => Promise<void>;
  /** Resolve a Telegram file_id to a data URL so proactive turns can inspect images. */
  resolveTelegramFileAsDataUrl: (fileId: string, signal?: AbortSignal) => Promise<string | null>;
  resolveTelegramFile?: (fileId: string, signal?: AbortSignal) => Promise<Buffer>;
}

export interface ProactiveDependencies {
  dispatchVoice: typeof voiceService.dispatch;
  config: typeof config;
  containsTwitterStatusUrl: typeof containsTwitterStatusUrl;
  probeGate: typeof probeGate;
  generateAiTurn: typeof generateAiTurn;
  getHistory: typeof getHistory;
  pushMessage: typeof pushMessage;
  formatHistoryAsContext: typeof formatHistoryAsContext;
  getStickerEmojiByFileId: typeof getStickerEmojiByFileId;
  groupRuntime: typeof groupRuntime;
  logger: typeof logger;
  now: () => number;
  setTimeout: typeof setTimeout;
  clearTimeout: typeof clearTimeout;
  setInterval: typeof setInterval;
  clearInterval: typeof clearInterval;
}

function collectRecentImageMediaRefs(recentHistory: HistoryEntry[]): RichMediaRef[] {
  const refs: RichMediaRef[] = [];
  const seen = new Set<string>();

  for (let i = recentHistory.length - 1; i >= 0; i--) {
    const entry = recentHistory[i];
    if (!entry || entry.uid === "bot" || entry.uid === "system") continue;
    for (const media of Array.isArray(entry.mediaRefs) ? entry.mediaRefs : []) {
      if (!media || typeof media !== "object") continue;
      if (media.type !== "image" || !media.fileId || seen.has(media.fileId)) continue;
      seen.add(media.fileId);
      refs.push({
        type: "image",
        source:
          media.source === "current" || media.source === "reply_to" ? media.source : "current",
        fileId: media.fileId,
        ...(media.thumbnailFileId ? { thumbnailFileId: media.thumbnailFileId } : {}),
      });
    }
    if (refs.length > 0) break;
  }

  return refs.slice(0, 2);
}

export function createProactiveChecker(overrides: Partial<ProactiveDependencies> = {}) {
  const dependencies: ProactiveDependencies = {
    config,
    dispatchVoice: voiceService.dispatch,
    containsTwitterStatusUrl,
    probeGate,
    generateAiTurn,
    getHistory,
    pushMessage,
    formatHistoryAsContext,
    getStickerEmojiByFileId,
    groupRuntime,
    logger,
    now: Date.now,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    ...overrides,
  };
  const {
    config: runtimeConfig,
    containsTwitterStatusUrl: containsStatusUrl,
    probeGate: runProbeGate,
    generateAiTurn: runAiTurn,
    getHistory: loadHistory,
    pushMessage: appendMessage,
    formatHistoryAsContext: formatContext,
    getStickerEmojiByFileId: lookupStickerEmoji,
    groupRuntime: runtime,
    logger: log,
    now,
  } = dependencies;
  const activityDefaults = {
    proactiveCheckIntervalMs: runtimeConfig.proactiveCheckIntervalMs,
    proactiveWindowMs: runtimeConfig.proactiveWindowMs,
    proactiveMediumMessageThreshold: runtimeConfig.proactiveMediumMessageThreshold,
    proactiveHighMessageThreshold: runtimeConfig.proactiveHighMessageThreshold,
    proactiveCooldownLowMs: runtimeConfig.proactiveCooldownLowMs,
    proactiveCooldownMediumMs: runtimeConfig.proactiveCooldownMediumMs,
    proactiveCooldownHighMs: runtimeConfig.proactiveCooldownHighMs,
  };
  let activity = activityDefaults;
  let invalidConfigLogged = false;
  const MESSAGE_DELAY_MS = runtimeConfig.proactiveMessageDelayMs;
  const MAX_FAILURES = runtimeConfig.proactiveMaxFailures;
  let lastBotMessageTime = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = true;
  let running = false;
  let consecutiveFailures = 0;
  let lastCheckAt: number | null = null;
  let lastSuccessAt: number | null = null;
  let lastFailureAt: number | null = null;
  let lastError: string | null = null;

  async function refreshActivityConfig(path: string): Promise<void> {
    try {
      const raw = await readFile(path, "utf8").catch((err: NodeJS.ErrnoException) => {
        if (err.code === "ENOENT") return "{}";
        throw err;
      });
      const overrides = proactiveConfigOverrides.parse(JSON.parse(raw));
      // JSON has no undefined values, so omitted keys inherit the environment defaults.
      const next = { ...activityDefaults, ...overrides } as typeof activityDefaults;
      if (next.proactiveHighMessageThreshold <= next.proactiveMediumMessageThreshold) {
        throw new Error("High activity threshold must exceed medium activity threshold");
      }
      activity = next;
      invalidConfigLogged = false;
    } catch {
      if (!invalidConfigLogged) {
        log.warn("proactive: cannot load activity config; keeping previous settings");
        invalidConfigLogged = true;
      }
    }
  }

  function getCooldownMs(activityCount: number): number {
    if (activityCount >= activity.proactiveHighMessageThreshold)
      return activity.proactiveCooldownHighMs;
    if (activityCount >= activity.proactiveMediumMessageThreshold)
      return activity.proactiveCooldownMediumMs;
    return activity.proactiveCooldownLowMs;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /**
   * Call this whenever the bot sends a message (triggered or proactive)
   * to reset the cooldown clock.
   */
  function touchBotActivity(): void {
    lastBotMessageTime = now();
  }

  function getProactiveHealthSnapshot(): Readonly<ProactiveHealthSnapshot> {
    return Object.freeze({
      running,
      scheduled: timer !== null && !stopped,
      stopped,
      consecutiveFailures,
      lastCheckAt,
      lastSuccessAt,
      lastFailureAt,
      lastError,
    });
  }

  function getNextCheckDelayMs(): number {
    const interval = activity.proactiveCheckIntervalMs;
    if (consecutiveFailures === 0) return interval;

    const boundedFailureCount = Math.min(
      consecutiveFailures,
      Math.max(1, Math.floor(MAX_FAILURES)),
    );
    return Math.min(interval * 2 ** (boundedFailureCount - 1), 2_147_483_647);
  }

  function scheduleNextCheck(callbacks: ProactiveCallbacks, delayMs: number): void {
    if (stopped) return;
    timer = dependencies.setTimeout(() => {
      timer = null;
      void check(callbacks);
    }, delayMs);
    timer.unref?.();
  }

  async function check(callbacks: ProactiveCallbacks): Promise<void> {
    if (stopped) return;

    running = true;
    lastCheckAt = now();
    let failed = false;

    try {
      if (runtimeConfig.proactiveConfigPath) {
        await refreshActivityConfig(runtimeConfig.proactiveConfigPath);
        if (stopped) return;
      }
      const currentTime = now();
      const windowMs = activity.proactiveWindowMs;
      const history = loadHistory(runtimeConfig.tgGroupId);
      let latestBotIndex = -1;
      for (let i = history.length - 1; i >= 0; i--) {
        if (history[i]?.uid === "bot") {
          latestBotIndex = i;
          break;
        }
      }
      const latestBotHistoryTime = latestBotIndex >= 0 ? history[latestBotIndex]!.timestamp : 0;
      const recentWindow = history.filter((entry) => entry.timestamp > currentTime - windowMs);
      const referenceHistory =
        latestBotIndex >= 0 && latestBotHistoryTime <= currentTime - windowMs
          ? [history[latestBotIndex]!, ...recentWindow]
          : recentWindow;
      const recentHistory = history
        .slice(latestBotIndex + 1)
        .filter((entry) => entry.timestamp > currentTime - windowMs);
      const candidateHistory = recentHistory.filter((entry) => !containsStatusUrl(entry.text));
      const safeReferenceHistory = referenceHistory.filter(
        (entry) => entry.uid === "bot" || !containsStatusUrl(entry.text),
      );

      // A bot output consumes everything before it; proactive turns only consider
      // new real-user messages that arrived afterwards.
      const recentCount = candidateHistory.filter(
        (entry) => entry.uid !== "bot" && entry.uid !== "system",
      ).length;

      if (recentCount === 0) return;
      if (!runtime.canRunProactive()) return;

      const cooldown = getCooldownMs(recentCount);
      const effectiveLastBotMessageTime = Math.max(lastBotMessageTime, latestBotHistoryTime);
      if (currentTime - effectiveLastBotMessageTime < cooldown) return;

      const activityRevision = runtime.getActivityRevision();
      const ran = await runtime.runProactiveTurn(async (signal) => {
        // Collect recent members for the probe gate context
        const memberMap = new Map<string, { name: string; username?: string }>();
        for (const entry of candidateHistory) {
          if (entry.uid !== "bot" && entry.uid !== "system" && !memberMap.has(entry.uid)) {
            memberMap.set(entry.uid, {
              name: entry.name,
              ...(entry.username ? { username: entry.username } : {}),
            });
          }
        }
        const recentMembers = Array.from(memberMap.entries()).map(([uid, info]) => ({
          uid,
          name: info.name,
          ...(info.username ? { username: info.username } : {}),
        }));

        const shouldProceed = await runProbeGate({
          recentConversation: safeReferenceHistory
            .map((entry) => {
              const label = entry.username
                ? `[${entry.name} (@${entry.username})]`
                : `[${entry.name}]`;
              return `${label}: ${entry.text}`;
            })
            .join("\n"),
          candidateConversation: candidateHistory
            .map((entry) => {
              const label = entry.username
                ? `[${entry.name} (@${entry.username})]`
                : `[${entry.name}]`;
              return `${label}: ${entry.text}`;
            })
            .join("\n"),
          recentMembers,
          abortSignal: signal,
        });

        if (stopped || signal.aborted || !shouldProceed) {
          // Probe decided to stay silent — skip the full model run entirely.
          return;
        }

        if (runtime.getActivityRevision() !== activityRevision) {
          log.info({ phase: "after_probe" }, "proactive: conversation changed, skipping");
          return;
        }

        // Direct replies update this timestamp even when they bypass the runtime queue.
        const botActivitySnapshot = lastBotMessageTime;
        if (botActivitySnapshot > effectiveLastBotMessageTime) {
          log.info({ phase: "after_probe" }, "proactive: bot activity changed, skipping");
          return;
        }

        // Signal "typing..." to the group while the full model runs
        // Use an interval to keep it alive during long DeepSeek thinking phases
        const typingTimer = dependencies.setInterval(() => {
          callbacks.sendChatAction("typing", signal).catch(() => void 0);
        }, 4500);
        await callbacks.sendChatAction("typing", signal).catch(() => void 0);

        const formattedHistory = formatContext(safeReferenceHistory);
        const formattedCandidates = formatContext(candidateHistory);

        // Collect recent bot messages for human-likeness feedback
        const recentBotMessages = history
          .filter((entry) => entry.timestamp > currentTime - windowMs && entry.uid === "bot")
          .map((e) => e.text)
          .slice(-5);

        // Use the current conversation context for the proactive response
        let result;
        try {
          const runtimeContext = await runtime.loadContext();
          if (stopped || signal.aborted || runtime.getActivityRevision() !== activityRevision)
            return;
          const recentImageMediaRefs = collectRecentImageMediaRefs(candidateHistory);
          const candidateFiles = candidateHistory
            .filter((entry) => entry.uid !== "bot" && entry.uid !== "system")
            .flatMap((entry) =>
              (entry.mediaRefs ?? [])
                .filter((ref) => ref.source === "current" && ref.fileId && ref.type !== "sticker")
                .map((ref) => ({
                  fileId: ref.fileId!,
                  type: ref.type,
                  ...(ref.filename ? { filename: ref.filename } : {}),
                })),
            );
          const telegramFiles = callbacks.resolveTelegramFile
            ? createTelegramFileAccess(candidateFiles, callbacks.resolveTelegramFile)
            : undefined;
          const hasFiles = !!telegramFiles?.attachments.length;
          result = await runAiTurn({
            userContext: { uid: "proactive", nickname: "", memories: [] },
            userMessage:
              recentImageMediaRefs.length > 0
                ? `（主动性回复：只能回应下方候选消息，其他历史仅用于理解前因。候选中包含图片；若要围绕图片发言，必须先理解图片内容。）\n${formattedCandidates}`
                : `（主动性回复：只能回应下方候选消息，其他历史仅用于理解前因。）\n${formattedCandidates}`,
            recentConversation: runtimeContext.recentEventsText || formattedHistory,
            ...(runtimeContext.summary ? { conversationSummary: runtimeContext.summary } : {}),
            recentMembers,
            tier: "simple", // proactive messages should always be short
            needsSearch: false,
            systemHint: null,
            wasMentioned: false,
            wasRepliedTo: false,
            recentBotMessages,
            allowPersistentTools: false,
            abortSignal: signal,
            ...(recentImageMediaRefs.length > 0 ? { mediaRefs: recentImageMediaRefs } : {}),
            resolveTelegramFileAsDataUrl: callbacks.resolveTelegramFileAsDataUrl,
            ...(telegramFiles ? { telegramFiles } : {}),
            allowRichContentTools: recentImageMediaRefs.length > 0 || hasFiles,
            ...(recentImageMediaRefs.length > 0 || hasFiles ? { allowMediaTools: true } : {}),
          });
        } finally {
          dependencies.clearInterval(typingTimer);
        }

        if (stopped || signal.aborted) return;
        if (result.action === "dismiss") {
          log.info("proactive: full model chose to dismiss after probe activation");
          await runtime.recordTurn({
            kind: "proactive",
            startedAt: now() - (result.metrics?.latencyMs ?? 0),
            completedAt: now(),
            model: result.metrics?.model ?? "unknown",
            tier: "simple",
            needsSearch: false,
            toolCalls: result.metrics?.toolCalls ?? [],
            action: "dismiss",
            messages: [],
            ...(result.metrics?.inputTokens != null
              ? { inputTokens: result.metrics.inputTokens }
              : {}),
            ...(result.metrics?.outputTokens != null
              ? { outputTokens: result.metrics.outputTokens }
              : {}),
            ...(result.metrics?.cachedInputTokens != null
              ? { cachedInputTokens: result.metrics.cachedInputTokens }
              : {}),
            ...(result.metrics?.latencyMs != null ? { latencyMs: result.metrics.latencyMs } : {}),
          });
          return;
        }

        const conversationChanged = () =>
          stopped ||
          signal.aborted ||
          runtime.getActivityRevision() !== activityRevision ||
          lastBotMessageTime !== botActivitySnapshot;
        if (conversationChanged()) {
          log.info({ phase: "before_send" }, "proactive: conversation changed, dropping result");
          return;
        }

        log.info(
          {
            candidateMessages: recentCount,
            candidateStartTs: candidateHistory[0]?.timestamp ?? null,
            candidateEndTs: candidateHistory.at(-1)?.timestamp ?? null,
          },
          "proactive: sending reply for new messages",
        );

        // Send all text messages from the result, formatted for Telegram HTML
        const sentMessages: string[] = [];
        let dispatchFailed = false;
        for (let i = 0; i < result.messages.length; i++) {
          if (i > 0 && conversationChanged()) {
            log.info({ phase: "between_messages" }, "proactive: conversation changed, stopping");
            break;
          }
          const msg = result.messages[i]!;
          if (!(await callbacks.sendText(msg, signal))) {
            dispatchFailed = true;
            break;
          }
          sentMessages.push(msg);
          appendMessage(
            runtimeConfig.tgGroupId,
            "bot",
            runtimeConfig.botUsername,
            msg.slice(0, MAX_BUFFER_TEXT),
          );
          await runtime.recordBotMessages({ messages: [msg] });

          // Stagger messages to mimic human typing rhythm, but not after the last one
          if (i < result.messages.length - 1) {
            await new Promise((resolve) => dependencies.setTimeout(resolve, MESSAGE_DELAY_MS));
          }
        }

        // Dispatch sticker — either after text messages, or sticker-only (no text)
        const stickerFileId =
          result.stickerFileId && !dispatchFailed && !conversationChanged()
            ? result.stickerFileId
            : null;
        let sentStickerFileId: string | null = null;
        if (stickerFileId) {
          if (await callbacks.sendSticker(stickerFileId, signal)) {
            sentStickerFileId = stickerFileId;
            if (sentMessages.length === 0) {
              const emoji = lookupStickerEmoji(sentStickerFileId) ?? "🐱";
              appendMessage(
                runtimeConfig.tgGroupId,
                "bot",
                runtimeConfig.botUsername,
                `[贴纸 ${emoji}: ${sentStickerFileId}]`,
              );
              await runtime.recordBotMessages({
                messages: [],
                stickerFileId: sentStickerFileId,
              });
            }
          } else {
            dispatchFailed = true;
          }
        }

        if (
          !dispatchFailed &&
          !conversationChanged() &&
          sentMessages.length > 0 &&
          callbacks.sendVoice
        ) {
          const marker = await dependencies.dispatchVoice({
            ...(result.voice ? { intent: result.voice } : {}),
            messages: sentMessages,
            signal,
            canSend: () => !conversationChanged() && !stopped,
            send: callbacks.sendVoice,
          });
          if (marker) {
            sentMessages.push(marker);
            appendMessage(runtimeConfig.tgGroupId, "bot", runtimeConfig.botUsername, marker);
            await runtime.recordBotMessages({ messages: [marker] });
          }
        }

        const sentOutput = sentMessages.length > 0 || sentStickerFileId !== null;
        const dispatchError = dispatchFailed || !sentOutput;

        await runtime.recordTurn({
          kind: "proactive",
          startedAt: now() - (result.metrics?.latencyMs ?? 0),
          completedAt: now(),
          model: result.metrics?.model ?? "unknown",
          tier: "simple",
          needsSearch: false,
          toolCalls: result.metrics?.toolCalls ?? [],
          action: dispatchError ? "error" : "send",
          messages: sentMessages,
          stickerFileId: sentStickerFileId,
          ...(dispatchError ? { error: "telegram proactive dispatch failed" } : {}),
          ...(result.metrics?.inputTokens != null
            ? { inputTokens: result.metrics.inputTokens }
            : {}),
          ...(result.metrics?.outputTokens != null
            ? { outputTokens: result.metrics.outputTokens }
            : {}),
          ...(result.metrics?.cachedInputTokens != null
            ? { cachedInputTokens: result.metrics.cachedInputTokens }
            : {}),
          ...(result.metrics?.latencyMs != null ? { latencyMs: result.metrics.latencyMs } : {}),
        });

        if (!sentOutput) throw new Error("telegram proactive dispatch failed");
        lastBotMessageTime = now();
      });
      if (!ran) return;
    } catch (err) {
      if (stopped) return;
      failed = true;
      consecutiveFailures++;
      lastFailureAt = now();
      lastError = err instanceof Error ? err.message : String(err);
      log.error(err, `proactive check failed (${consecutiveFailures} consecutive failures)`);
    } finally {
      running = false;
      if (!failed) {
        consecutiveFailures = 0;
        lastSuccessAt = now();
        lastError = null;
      }
      // Schedule next check only after current one finishes (prevents overlap)
      scheduleNextCheck(callbacks, getNextCheckDelayMs());
    }
  }

  /**
   * Start the proactive conversation checker.
   * @param callbacks - object with methods to send messages, stickers, and chat
   *   actions to the group.
   */
  function startProactiveChecker(callbacks: ProactiveCallbacks): void {
    if (timer) return;
    stopped = false;
    if (running) return; // An in-flight check will schedule the next one after resume.
    scheduleNextCheck(callbacks, activity.proactiveCheckIntervalMs);
  }

  /**
   * Stop the proactive checker.
   */
  function stopProactiveChecker(): void {
    stopped = true;
    if (timer) {
      dependencies.clearTimeout(timer);
      timer = null;
    }
  }

  return {
    touchBotActivity,
    getProactiveHealthSnapshot,
    startProactiveChecker,
    stopProactiveChecker,
    checkNow: check,
  };
}

const defaultChecker = createProactiveChecker();
export const touchBotActivity = defaultChecker.touchBotActivity;
export const getProactiveHealthSnapshot = defaultChecker.getProactiveHealthSnapshot;
export const startProactiveChecker = defaultChecker.startProactiveChecker;
export const stopProactiveChecker = defaultChecker.stopProactiveChecker;
