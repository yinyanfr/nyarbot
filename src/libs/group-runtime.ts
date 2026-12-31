import config from "../configs/env.js";
import { createHash } from "node:crypto";
import { APICallError } from "ai";
import {
  appendRuntimeEvent,
  appendRuntimeEventAndAdvance,
  commitRuntimeCompaction,
  appendTurnRecord,
  loadRecentRuntimeEvents,
  loadRecentTurnRecords,
  loadRuntimeGroupState,
  resetRuntimeConversationSummary,
  type RuntimeEventRecord,
  type RuntimeGroupStateDoc,
  type RuntimeMediaRef,
  type RuntimeReplyRef,
  type RuntimeTurnRecord,
} from "../services/persistence.js";
import { generateConversationCompaction } from "./ai.js";
import { logger } from "./logger.js";
import { knowledgeMaintenanceContext, knowledgeSnapshot } from "../services/knowledge.js";
import { clearHistory } from "./conversation-buffer.js";

type Timer = ReturnType<typeof setTimeout>;
const MESSAGE_CONTENT_SIGNATURE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

type RuntimeConfig = Pick<
  typeof config,
  | "botUsername"
  | "tgGroupId"
  | "runtimeDuplicateTextWindowMs"
  | "runtimeHotChatThreshold"
  | "runtimeInitialDelayMs"
  | "runtimeMaxContextEstTokens"
  | "runtimeMaxDelayMs"
  | "runtimeMaxRecentEvents"
  | "runtimeMediaFloodCooldownMs"
  | "runtimeMediaFloodThreshold"
  | "runtimeMediaFloodWindowMs"
  | "runtimeQuietDurationMs"
  | "runtimeQuietWindowMs"
  | "runtimeRetainRecentEvents"
  | "runtimeTypingExtendMs"
  | "runtimeUrlFloodThreshold"
  | "runtimeUrlFloodWindowMs"
  | "runtimeUserBurstThreshold"
  | "runtimeUserBurstWindowMs"
  | "runtimeUserCooldownMs"
>;

interface RuntimeLogger {
  info(data: object, message: string): void;
  warn(data: object, message: string): void;
  error(data: object, message: string): void;
}

export interface GroupRuntimeDependencies {
  clearHistory: typeof clearHistory;
  resetRuntimeConversationSummary: typeof resetRuntimeConversationSummary;
  knowledgeSnapshot: typeof knowledgeSnapshot;
  activeEventDirectory: typeof knowledgeMaintenanceContext;
  config: RuntimeConfig;
  appendRuntimeEvent: typeof appendRuntimeEvent;
  appendRuntimeEventAndAdvance: typeof appendRuntimeEventAndAdvance;
  appendTurnRecord: typeof appendTurnRecord;
  commitRuntimeCompaction: typeof commitRuntimeCompaction;
  generateConversationCompaction: typeof generateConversationCompaction;
  loadRecentRuntimeEvents: typeof loadRecentRuntimeEvents;
  loadRecentTurnRecords: typeof loadRecentTurnRecords;
  loadRuntimeGroupState: () => Promise<RuntimeGroupStateDoc>;
  logger: RuntimeLogger;
  now: () => number;
  setTimeout: (callback: () => void, delay: number) => Timer;
  clearTimeout: (timer: Timer) => void;
  queueMicrotask: (callback: () => void) => void;
}

const productionDependencies: GroupRuntimeDependencies = {
  clearHistory,
  resetRuntimeConversationSummary,
  knowledgeSnapshot,
  activeEventDirectory: knowledgeMaintenanceContext,
  config,
  appendRuntimeEvent,
  appendRuntimeEventAndAdvance,
  appendTurnRecord,
  commitRuntimeCompaction,
  generateConversationCompaction,
  loadRecentRuntimeEvents,
  loadRecentTurnRecords,
  loadRuntimeGroupState,
  logger,
  now: Date.now,
  setTimeout,
  clearTimeout,
  queueMicrotask,
};

export interface GroupRuntimeState {
  running: boolean;
  dirty: boolean;
  debounceTimer: Timer | null;
  maxDelayTimer: Timer | null;
  pendingSinceMs: number | null;
  quietUntilMs: number;
  lastProcessedMessageId: number | null;
  lastProcessedEventTs: number;
}

export interface IngestMessageInput {
  /** Trusted handler decision; never inferred from message content. */
  isAdmin?: boolean;
  sourceText?: string;
  sourceEligible?: boolean;
  chatId: string;
  messageId?: number;
  updateId?: number;
  editDate?: number;
  kind: "user_message" | "edited_message" | "command";
  uid: string;
  name: string;
  username?: string;
  text: string;
  mediaRefs: RuntimeMediaRef[];
  urls: string[];
  replyTo?: RuntimeReplyRef;
  ts?: number;
  triggered: boolean;
}

export interface IngestDecision {
  abuseNoticeSeconds?: number;
  accepted: boolean;
  ignoredReason?: string;
  allowAiTrigger: boolean;
  allowWebSearch: boolean;
  allowMediaTools: boolean;
  lateBindingStatus: string;
}

export interface RuntimeContext {
  summary: string;
  summaryCursorTs: number;
  recentEvents: RuntimeEventRecord[];
  recentEventsText: string;
}

interface UserRuntimeStats {
  recentRequests: Map<string, number[]>;
  cooldownUntilMs: number;
}

interface ScheduledTurn {
  label: string;
  execute: (signal: AbortSignal) => Promise<void>;
  onExpired?: (signal: AbortSignal) => Promise<void>;
}

interface QueuedCommand extends ScheduledTurn {
  expiresAt: number;
  timer: Timer;
}

const MAX_QUEUED_COMMANDS = 8;
const COMMAND_QUEUE_TTL_MS = 60_000;

function pruneOlderThan(values: number[], cutoff: number): number[] {
  return values.filter((value) => value >= cutoff);
}

function requestSignature(input: IngestMessageInput): string {
  const text = (input.sourceText ?? input.text)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\p{C}\s]+/gu, "");
  return createHash("sha256")
    .update(
      JSON.stringify({
        text,
        media: input.mediaRefs.map((ref) => `${ref.type}:${ref.fileId}`).sort(),
        urls: [...input.urls].sort(),
        reply: input.replyTo
          ? [input.replyTo.uid, input.replyTo.messageId, input.replyTo.text]
          : null,
      }),
    )
    .digest("hex");
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

function preview(text: string, maxLen = 180): string {
  const oneLine = text.replace(/\s+/g, " ").trim();
  return oneLine.length > maxLen ? `${oneLine.slice(0, maxLen - 3)}...` : oneLine;
}

function formatRuntimeEvent(event: RuntimeEventRecord): string {
  const date = new Date(event.ts).toISOString();
  const label = event.username ? `${event.name} (@${event.username})` : event.name;
  const ignored = event.ignoredReason ? ` ignored=${event.ignoredReason}` : "";
  const urls = event.urls.length ? ` urls=${event.urls.join(",")}` : "";
  const media = event.mediaRefs.length
    ? ` media=${event.mediaRefs.map((m) => m.type).join(",")}`
    : "";
  const reply = event.replyTo
    ? ` reply_to_uid=${event.replyTo.uid} reply_to_name=${JSON.stringify(event.replyTo.name)}${event.replyTo.messageId != null ? ` reply_to_message_id=${event.replyTo.messageId}` : ""} reply_to_text=${JSON.stringify(preview(event.replyTo.text ?? "", 80))}`
    : "";
  return `[${date}] ${event.kind}${ignored}${event.eventId ? ` event_id=${event.eventId}` : ""} ${label}(${event.uid})${reply}: ${preview(event.text)}${urls}${media}${event.sourceEligible && event.sourceText ? ` direct_source=${JSON.stringify(preview(event.sourceText, 500))}` : ""}`;
}

function formatTurnRecord(turn: RuntimeTurnRecord): string {
  const date = new Date(turn.startedAt).toISOString();
  const tools = turn.toolCalls.map((toolCall) => toolCall.name).join(",");
  const messages = turn.messages.map((message) => preview(message, 80)).join(" / ");
  return `[${date}] ${turn.kind} ${turn.action} model=${turn.model} tier=${turn.tier ?? "n/a"} tools=${tools} messages=${messages}`;
}

function buildMessageContentSignature(input: IngestMessageInput): string {
  const media = input.mediaRefs
    .map((mediaRef) =>
      [mediaRef.source, mediaRef.type, mediaRef.fileId ?? "", mediaRef.thumbnailFileId ?? ""].join(
        ":",
      ),
    )
    .join("|");
  const urls = [...input.urls].sort().join("|");
  const replyTo = input.replyTo
    ? [input.replyTo.uid, input.replyTo.messageId ?? "", input.replyTo.text].join(":")
    : "";
  return JSON.stringify({
    text: input.text.trim(),
    media,
    urls,
    replyTo,
  });
}

class SingleGroupRuntime {
  readonly state: GroupRuntimeState = {
    running: false,
    dirty: false,
    debounceTimer: null,
    maxDelayTimer: null,
    pendingSinceMs: null,
    quietUntilMs: 0,
    lastProcessedMessageId: null,
    lastProcessedEventTs: 0,
  };

  private readonly seenMessageKeys = new Map<string, number>();
  private readonly messageContentSignatures = new Map<string, { signature: string; ts: number }>();
  private readonly userStats = new Map<string, UserRuntimeStats>();
  private readonly recentRealUserEvents: number[] = [];
  private pendingTurn: ScheduledTurn | null = null;
  private readonly queuedCommandTurns: QueuedCommand[] = [];
  private readonly pendingCommandNotices = new Set<Promise<void>>();
  private readonly shutdown = new AbortController();
  private conversation = new AbortController();
  private runningTurn: Promise<void> | undefined;
  private compacting = false;
  private compactRetryAt = 0;
  private activityRevision = 0;
  private activeIngestions = 0;
  private initialized = false;

  constructor(private readonly dependencies: GroupRuntimeDependencies) {}

  async resetConversation(): Promise<void> {
    this.conversation.abort(new Error("Conversation reset"));
    this.conversation = new AbortController();
    this.clearTimers();
    this.pendingTurn = null;
    this.state.dirty = false;
    for (const turn of this.queuedCommandTurns) this.dependencies.clearTimeout(turn.timer);
    this.queuedCommandTurns.length = 0;
    this.activityRevision++;
    this.dependencies.clearHistory(this.dependencies.config.tgGroupId);
    await this.dependencies.resetRuntimeConversationSummary();
  }

  async close(): Promise<void> {
    this.shutdown.abort();
    this.clearTimers();
    this.pendingTurn = null;
    for (const turn of this.queuedCommandTurns) this.dependencies.clearTimeout(turn.timer);
    this.queuedCommandTurns.length = 0;
    await Promise.all([this.runningTurn, ...this.pendingCommandNotices]);
  }

  private runTurn(execute: ScheduledTurn["execute"]): Promise<void> {
    this.shutdown.signal.throwIfAborted();
    const turn = execute(AbortSignal.any([this.shutdown.signal, this.conversation.signal]));
    this.runningTurn = turn.then(
      () => undefined,
      () => undefined,
    );
    return turn;
  }

  async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    try {
      const runtime = await this.dependencies.loadRuntimeGroupState();
      this.state.lastProcessedMessageId = runtime.lastProcessedMessageId ?? null;
      this.state.lastProcessedEventTs = runtime.summaryCursorTs;
    } catch (err) {
      this.dependencies.logger.warn({ err }, "group runtime init failed");
    }
  }

  getStatusSnapshot(): {
    running: boolean;
    dirty: boolean;
    debouncing: boolean;
    quietUntilMs: number;
    quietRemainingMs: number;
    pendingSinceMs: number | null;
  } {
    const now = this.dependencies.now();
    return {
      running: this.state.running,
      dirty: this.state.dirty,
      debouncing: this.state.debounceTimer !== null,
      quietUntilMs: this.state.quietUntilMs,
      quietRemainingMs: Math.max(0, this.state.quietUntilMs - now),
      pendingSinceMs: this.state.pendingSinceMs,
    };
  }

  async loadContext(): Promise<RuntimeContext> {
    await this.init();
    const runtime = await this.dependencies.loadRuntimeGroupState();
    const recentEvents = await this.dependencies.loadRecentRuntimeEvents({
      afterTs: runtime.summaryCursorTs,
      limit:
        this.dependencies.config.runtimeMaxRecentEvents +
        this.dependencies.config.runtimeRetainRecentEvents,
      newestFirst: true,
    });
    this.dependencies.logger.info(
      {
        summaryCursorTs: runtime.summaryCursorTs,
        summaryChars: runtime.summary.length,
        summaryHash: createHash("sha256").update(runtime.summary).digest("hex"),
        eventIds: recentEvents.flatMap((event) => (event.eventId ? [event.eventId] : [])),
        eventCount: recentEvents.length,
      },
      "runtime context assembled",
    );
    return {
      summary: runtime.summary,
      summaryCursorTs: runtime.summaryCursorTs,
      recentEvents,
      recentEventsText: recentEvents.map(formatRuntimeEvent).join("\n"),
    };
  }

  async ingestUserMessage(input: IngestMessageInput): Promise<IngestDecision> {
    this.activeIngestions++;
    this.activityRevision++;
    try {
      return await this.ingestUserMessageInternal(input);
    } finally {
      this.activeIngestions--;
    }
  }

  private async ingestUserMessageInternal(input: IngestMessageInput): Promise<IngestDecision> {
    await this.init();
    const now = input.ts ?? this.dependencies.now();
    const messageKey = `${input.chatId}:${input.messageId ?? "none"}:${input.editDate ?? "none"}`;
    const contentKey = input.messageId != null ? `${input.chatId}:${input.messageId}` : null;
    const oldSeenCutoff = now - 10 * 60 * 1000;
    for (const [key, ts] of this.seenMessageKeys) {
      if (ts < oldSeenCutoff) this.seenMessageKeys.delete(key);
    }
    const oldContentCutoff = now - MESSAGE_CONTENT_SIGNATURE_TTL_MS;
    for (const [key, entry] of this.messageContentSignatures) {
      if (entry.ts < oldContentCutoff) this.messageContentSignatures.delete(key);
    }

    let ignoredReason: string | undefined;
    if (input.messageId != null && this.seenMessageKeys.has(messageKey)) {
      ignoredReason = "duplicate_message";
    }
    const contentSignature = buildMessageContentSignature(input);
    if (!ignoredReason && input.kind === "edited_message" && contentKey) {
      const lastContent = this.messageContentSignatures.get(contentKey);
      if (lastContent?.signature === contentSignature) {
        ignoredReason = "non_content_edit";
      }
    }
    this.seenMessageKeys.set(messageKey, now);
    if (contentKey) {
      this.messageContentSignatures.set(contentKey, { signature: contentSignature, ts: now });
    }

    let abuseNoticeSeconds: number | undefined;
    if (!ignoredReason && input.triggered && !input.isAdmin) {
      const stats = this.getUserStats(input.uid);
      if (stats.cooldownUntilMs > now) {
        ignoredReason = "repeated_bot_requests";
      } else {
        for (const [key, timestamps] of stats.recentRequests) {
          const recent = pruneOlderThan(
            timestamps,
            now - this.dependencies.config.runtimeUserBurstWindowMs,
          );
          if (recent.length) stats.recentRequests.set(key, recent);
          else stats.recentRequests.delete(key);
        }
        const key = requestSignature(input);
        const timestamps = [...(stats.recentRequests.get(key) ?? []), now];
        stats.recentRequests.set(key, timestamps);
        // Bound bookkeeping without treating diverse requests as abuse.
        if (stats.recentRequests.size > 128) {
          stats.recentRequests.delete(stats.recentRequests.keys().next().value!);
        }
        if (timestamps.length > this.dependencies.config.runtimeUserBurstThreshold) {
          stats.cooldownUntilMs = now + this.dependencies.config.runtimeUserCooldownMs;
          stats.recentRequests.clear();
          ignoredReason = "repeated_bot_requests";
          abuseNoticeSeconds = Math.ceil(this.dependencies.config.runtimeUserCooldownMs / 1000);
        }
      }
    }

    // Sharing media/links is not harassment. Per-task safety budgets still apply.
    const allowWebSearch = true;
    const allowMediaTools = true;

    this.recentRealUserEvents.push(now);
    while (
      this.recentRealUserEvents.length > 0 &&
      this.recentRealUserEvents[0]! < now - this.dependencies.config.runtimeQuietWindowMs
    ) {
      this.recentRealUserEvents.shift();
    }
    if (this.recentRealUserEvents.length >= this.dependencies.config.runtimeHotChatThreshold) {
      this.state.quietUntilMs = Math.max(
        this.state.quietUntilMs,
        now + this.dependencies.config.runtimeQuietDurationMs,
      );
    }

    const quiet = this.state.quietUntilMs > now;
    const allowAiTrigger = input.triggered && !ignoredReason && (!quiet || input.triggered);

    const event: RuntimeEventRecord = {
      ...(input.sourceText !== undefined ? { sourceText: input.sourceText } : {}),
      ...(input.sourceEligible !== undefined ? { sourceEligible: input.sourceEligible } : {}),
      chatId: input.chatId,
      ...(input.messageId != null ? { messageId: input.messageId } : {}),
      ...(input.updateId != null ? { updateId: input.updateId } : {}),
      kind: input.kind,
      uid: input.uid,
      name: input.name,
      ...(input.username ? { username: input.username } : {}),
      text: input.text,
      mediaRefs: input.mediaRefs,
      urls: input.urls,
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      ts: now,
      ...(ignoredReason ? { ignoredReason } : {}),
    };

    this.state.lastProcessedEventTs = now;
    if (input.messageId != null) {
      this.state.lastProcessedMessageId = input.messageId;
      await this.dependencies.appendRuntimeEventAndAdvance(event, input.messageId);
    } else {
      await this.dependencies.appendRuntimeEvent(event);
    }

    const disabledReasons: string[] = [];
    if (quiet)
      disabledReasons.push(`quiet_mode_until=${new Date(this.state.quietUntilMs).toISOString()}`);
    if (ignoredReason) disabledReasons.push(`ignored=${ignoredReason}`);

    return {
      ...(abuseNoticeSeconds !== undefined ? { abuseNoticeSeconds } : {}),
      accepted: !ignoredReason,
      ...(ignoredReason ? { ignoredReason } : {}),
      allowAiTrigger,
      allowWebSearch,
      allowMediaTools,
      lateBindingStatus: disabledReasons.join("; "),
    };
  }

  async recordBotMessages(params: {
    messages: string[];
    messageId?: number;
    replyTo?: RuntimeReplyRef;
    stickerFileId?: string | null;
    kind?: RuntimeEventRecord["kind"];
  }): Promise<void> {
    try {
      const now = this.dependencies.now();
      for (const message of params.messages) {
        await this.dependencies.appendRuntimeEvent({
          chatId: this.dependencies.config.tgGroupId,
          kind: params.kind ?? "bot_message",
          uid: "bot",
          ...(params.messageId != null ? { messageId: params.messageId } : {}),
          ...(params.replyTo ? { replyTo: params.replyTo } : {}),
          name: this.dependencies.config.botUsername,
          text: message,
          sourceText: message,
          sourceEligible: true,
          mediaRefs: [],
          urls: [],
          ts: now,
        });
      }
      if (params.messages.length === 0 && params.stickerFileId) {
        await this.dependencies.appendRuntimeEvent({
          chatId: this.dependencies.config.tgGroupId,
          kind: params.kind ?? "bot_message",
          uid: "bot",
          name: this.dependencies.config.botUsername,
          text: `[贴纸: ${params.stickerFileId}]`,
          mediaRefs: [{ type: "sticker", fileId: params.stickerFileId }],
          urls: [],
          ts: now,
        });
      }
    } catch (err) {
      this.dependencies.logger.warn({ err }, "runtime bot event persistence failed");
    }
  }

  async recordTurn(record: RuntimeTurnRecord): Promise<void> {
    try {
      await this.dependencies.appendTurnRecord(record);
    } catch (err) {
      this.dependencies.logger.warn({ err }, "runtime turn persistence failed");
      return;
    }
    await this.maybeCompact().catch((err: unknown) => {
      this.dependencies.logger.warn(
        { errorType: err instanceof Error ? err.name : "unknown" },
        "runtime compaction trigger failed",
      );
    });
  }

  schedulePassiveTurn(turn: ScheduledTurn): void {
    if (this.shutdown.signal.aborted) return;
    this.pendingTurn = turn;
    if (this.state.running) {
      this.state.dirty = true;
      return;
    }
    this.scheduleDebounce();
  }

  scheduleCommandTurn(turn: ScheduledTurn): boolean {
    if (this.shutdown.signal.aborted || this.queuedCommandTurns.length >= MAX_QUEUED_COMMANDS)
      return false;
    const queued: QueuedCommand = {
      ...turn,
      expiresAt: this.dependencies.now() + COMMAND_QUEUE_TTL_MS,
      timer: this.dependencies.setTimeout(() => {
        const index = this.queuedCommandTurns.indexOf(queued);
        if (index < 0) return;
        this.queuedCommandTurns.splice(index, 1);
        if (!queued.onExpired || this.shutdown.signal.aborted) return;
        const notice = queued
          .onExpired(AbortSignal.any([this.shutdown.signal, this.conversation.signal]))
          .catch((err: unknown) => {
            if (!this.shutdown.signal.aborted)
              this.dependencies.logger.warn(
                { err, label: queued.label },
                "command expiry notice failed",
              );
          })
          .finally(() => {
            this.pendingCommandNotices.delete(notice);
          });
        this.pendingCommandNotices.add(notice);
      }, COMMAND_QUEUE_TTL_MS),
    };
    queued.timer.unref?.();
    this.queuedCommandTurns.push(queued);
    if (
      !this.state.running &&
      !this.pendingTurn &&
      this.state.debounceTimer === null &&
      this.state.maxDelayTimer === null
    ) {
      this.dependencies.queueMicrotask(() => {
        void this.runQueuedCommandTurn();
      });
    }
    return true;
  }

  canRunProactive(): boolean {
    const now = this.dependencies.now();
    return (
      !this.state.running &&
      !this.shutdown.signal.aborted &&
      this.state.debounceTimer === null &&
      this.state.maxDelayTimer === null &&
      this.queuedCommandTurns.length === 0 &&
      this.activeIngestions === 0 &&
      this.state.quietUntilMs <= now
    );
  }

  getActivityRevision(): number {
    return this.activityRevision;
  }

  beginIncomingActivity(): () => void {
    this.activeIngestions++;
    this.activityRevision++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.activeIngestions--;
    };
  }

  async runProactiveTurn(execute: ScheduledTurn["execute"]): Promise<boolean> {
    if (!this.canRunProactive()) return false;
    this.state.running = true;
    try {
      await this.runTurn(execute);
      return true;
    } finally {
      this.state.running = false;
      if (this.state.dirty && this.pendingTurn) {
        this.state.dirty = false;
        this.scheduleDebounce();
      } else if (this.queuedCommandTurns.length > 0) {
        this.state.dirty = false;
        this.dependencies.queueMicrotask(() => {
          void this.runQueuedCommandTurn();
        });
      } else {
        this.state.dirty = false;
      }
    }
  }

  async maybeCompact(): Promise<void> {
    if (
      this.compacting ||
      this.shutdown.signal.aborted ||
      this.dependencies.now() < this.compactRetryAt
    )
      return;
    this.compacting = true;
    try {
      const runtime = await this.dependencies.loadRuntimeGroupState();
      const knowledgeState = this.dependencies.knowledgeSnapshot();
      const recentEvents = await this.dependencies.loadRecentRuntimeEvents({
        afterTs: runtime.summaryCursorTs,
        limit:
          this.dependencies.config.runtimeMaxRecentEvents +
          this.dependencies.config.runtimeRetainRecentEvents +
          80,
      });
      const recentText = recentEvents.map(formatRuntimeEvent).join("\n");
      const shouldCompact =
        recentEvents.length > this.dependencies.config.runtimeMaxRecentEvents ||
        estimateTokens(recentText) > this.dependencies.config.runtimeMaxContextEstTokens;
      if (
        !shouldCompact ||
        recentEvents.length <= this.dependencies.config.runtimeRetainRecentEvents
      )
        return;

      let compactUntilIndex = Math.max(
        0,
        recentEvents.length - this.dependencies.config.runtimeRetainRecentEvents,
      );
      const firstRetainedTs = recentEvents[compactUntilIndex]?.ts;
      while (compactUntilIndex > 0 && recentEvents[compactUntilIndex - 1]?.ts === firstRetainedTs) {
        compactUntilIndex--;
      }
      const eventsToCompact = recentEvents.slice(0, compactUntilIndex);
      const newCursorTs = eventsToCompact.at(-1)?.ts;
      if (!newCursorTs) return;

      const turns = await this.dependencies.loadRecentTurnRecords({
        afterTs: runtime.summaryCursorTs,
        limit: 120,
      });
      const eventText = eventsToCompact.map(formatRuntimeEvent).join("\n");
      const turnText = turns
        .filter((turn) => turn.startedAt <= newCursorTs)
        .map(formatTurnRecord)
        .join("\n");

      let result: Awaited<ReturnType<typeof generateConversationCompaction>>;
      try {
        result = await this.dependencies.generateConversationCompaction({
          previousSummary: runtime.summary,
          eventText,
          sourceEvents: eventsToCompact,
          turnText,
          knowledgeContext: this.dependencies.activeEventDirectory(eventText),
          abortSignal: this.shutdown.signal,
        });
      } catch (err) {
        if (this.shutdown.signal.aborted) return;
        this.compactRetryAt = this.dependencies.now() + 30_000;
        this.dependencies.logger.warn(
          {
            oldCursorTs: runtime.summaryCursorTs,
            newCursorTs,
            compactedEvents: eventsToCompact.length,
            previousSummaryLength: runtime.summary.length,
            eventTextLength: eventText.length,
            turnTextLength: turnText.length,
            ...(APICallError.isInstance(err)
              ? {
                  statusCode: err.statusCode,
                  url: err.url,
                }
              : {}),
            errorType: err instanceof Error ? err.name : "unknown",
          },
          "runtime compaction failed",
        );
        throw err;
      }

      if (this.shutdown.signal.aborted || !result.summary.trim()) return;
      const completedAt = this.dependencies.now();
      const committed = await this.dependencies.commitRuntimeCompaction(
        {
          oldCursorTs: runtime.summaryCursorTs,
          newCursorTs,
          summary: result.summary,
          inputTokens: result.inputTokens ?? 0,
          outputTokens: result.outputTokens ?? 0,
          createdAt: completedAt,
        },
        {
          summary: result.summary,
          summaryCursorTs: newCursorTs,
          lastCompactedAt: completedAt,
        },
        {
          drafts: result.knowledge ?? [],
          ...(result.retired?.length ? { retired: result.retired } : {}),
          scope: {
            ...knowledgeState,
            sourceIds: eventsToCompact.flatMap((event) => (event.eventId ? [event.eventId] : [])),
          },
        },
      );
      if (!committed) return;
      this.dependencies.logger.info(
        {
          oldCursorTs: runtime.summaryCursorTs,
          newCursorTs,
          compactedEvents: eventsToCompact.length,
        },
        "runtime compaction completed",
      );
    } finally {
      this.compacting = false;
    }
  }

  private getUserStats(uid: string): UserRuntimeStats {
    let stats = this.userStats.get(uid);
    if (!stats) {
      stats = {
        recentRequests: new Map(),
        cooldownUntilMs: 0,
      };
      this.userStats.set(uid, stats);
    }
    return stats;
  }

  private scheduleDebounce(): void {
    const now = this.dependencies.now();
    const isFirstSchedule = this.state.pendingSinceMs === null;
    if (this.state.pendingSinceMs === null) {
      this.state.pendingSinceMs = now;
      this.state.maxDelayTimer = this.dependencies.setTimeout(
        () => void this.runPendingTurn(),
        this.dependencies.config.runtimeMaxDelayMs,
      );
      this.state.maxDelayTimer.unref?.();
    }

    if (this.state.debounceTimer) this.dependencies.clearTimeout(this.state.debounceTimer);
    const delay =
      this.state.quietUntilMs > now
        ? this.dependencies.config.runtimeMaxDelayMs
        : isFirstSchedule
          ? this.dependencies.config.runtimeInitialDelayMs
          : this.dependencies.config.runtimeTypingExtendMs;
    this.state.debounceTimer = this.dependencies.setTimeout(
      () => void this.runPendingTurn(),
      delay,
    );
    this.state.debounceTimer.unref?.();
  }

  private clearTimers(): void {
    if (this.state.debounceTimer) this.dependencies.clearTimeout(this.state.debounceTimer);
    if (this.state.maxDelayTimer) this.dependencies.clearTimeout(this.state.maxDelayTimer);
    this.state.debounceTimer = null;
    this.state.maxDelayTimer = null;
    this.state.pendingSinceMs = null;
  }

  private async runPendingTurn(): Promise<void> {
    if (this.shutdown.signal.aborted) return;
    if (this.state.running) {
      this.state.dirty = true;
      return;
    }
    const turn = this.pendingTurn;
    if (!turn) {
      this.clearTimers();
      return;
    }

    this.clearTimers();
    this.pendingTurn = null;
    this.state.running = true;
    try {
      this.dependencies.logger.info({ label: turn.label }, "group runtime starting AI turn");
      await this.runTurn(turn.execute);
    } catch (err) {
      if (this.shutdown.signal.aborted) return;
      this.dependencies.logger.error(
        { err, label: turn.label },
        "group runtime scheduled turn failed",
      );
    } finally {
      this.state.running = false;
      if (this.state.dirty && this.pendingTurn) {
        this.state.dirty = false;
        this.scheduleDebounce();
      } else if (this.queuedCommandTurns.length > 0) {
        this.state.dirty = false;
        void this.runQueuedCommandTurn();
      } else {
        this.state.dirty = false;
      }
    }
  }

  private async runQueuedCommandTurn(): Promise<void> {
    if (this.state.running || this.shutdown.signal.aborted) return;
    if (this.pendingTurn || this.state.debounceTimer !== null || this.state.maxDelayTimer !== null)
      return;
    const turn = this.queuedCommandTurns.shift();
    if (!turn) return;
    this.dependencies.clearTimeout(turn.timer);

    this.state.running = true;
    try {
      if (turn.expiresAt <= this.dependencies.now()) {
        if (turn.onExpired) await this.runTurn(turn.onExpired);
        return;
      }
      this.dependencies.logger.info({ label: turn.label }, "group runtime starting command turn");
      await this.runTurn(turn.execute);
    } catch (err) {
      if (this.shutdown.signal.aborted) return;
      this.dependencies.logger.error(
        { err, label: turn.label },
        "group runtime command turn failed",
      );
    } finally {
      this.state.running = false;
      if (this.state.dirty && this.pendingTurn) {
        this.state.dirty = false;
        this.scheduleDebounce();
      } else if (this.queuedCommandTurns.length > 0) {
        this.state.dirty = false;
        this.dependencies.queueMicrotask(() => {
          void this.runQueuedCommandTurn();
        });
      } else {
        this.state.dirty = false;
      }
    }
  }
}

export function createGroupRuntime(
  dependencies: GroupRuntimeDependencies = productionDependencies,
): SingleGroupRuntime {
  return new SingleGroupRuntime(dependencies);
}

export const groupRuntime = createGroupRuntime();
