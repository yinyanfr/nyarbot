import { isAbsolute } from "node:path";

function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

function parseNumberEnv(key: string, fallback: number): number {
  const raw = process.env[key];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error(`Invalid environment variable: ${key} must be a non-negative number`);
  }
  return parsed;
}

function parsePositiveIntegerEnv(key: string, fallback: number): number {
  const value = parseNumberEnv(key, fallback);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid environment variable: ${key} must be a positive integer`);
  }
  return value;
}

function validateTimezone(timezone: string): string {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone });
    return timezone;
  } catch {
    throw new Error(`Invalid environment variable: APP_TIMEZONE is not a valid IANA timezone`);
  }
}

function validateBackupPassphrase(value: string): string {
  if (value.length < 20) {
    throw new Error(
      "Invalid environment variable: DATABASE_BACKUP_PASSPHRASE must be at least 20 characters",
    );
  }
  if (value.length > 1024) {
    throw new Error("Invalid environment variable: DATABASE_BACKUP_PASSPHRASE is too long");
  }
  return value;
}

function validateBackupSchedule(value: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59) {
    throw new Error(
      "Invalid environment variable: DATABASE_BACKUP_SCHEDULE must use HH:mm (24-hour) format",
    );
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv) {
  const previous = process.env;
  process.env = env;
  try {
    const required = [
      "BOT_USERNAME",
      "BOT_API_KEY",
      "TG_ADMIN_UID",
      "TG_GROUP_ID",
      "DEEPSEEK_API_KEY",
      "TAVILY_API_KEY",
      "CF_AIG_TOKEN",
      "CF_ACCOUNT_ID",
      "DATABASE_BACKUP_PASSPHRASE",
    ] as const;
    for (const key of required) requireEnv(key);
    const telegramApiRoot = (process.env.TELEGRAM_API_ROOT || "https://api.telegram.org").replace(
      /\/+$/,
      "",
    );
    const apiUrl = new URL(telegramApiRoot);
    if (
      !["http:", "https:"].includes(apiUrl.protocol) ||
      apiUrl.username ||
      apiUrl.password ||
      apiUrl.search ||
      apiUrl.hash
    ) {
      throw new Error(
        "Invalid environment variable: TELEGRAM_API_ROOT must be an HTTP(S) URL without credentials, query or fragment",
      );
    }
    const telegramLocalFileDirectory = process.env.TELEGRAM_LOCAL_FILE_DIRECTORY || "";
    const aivisSpeechUrl = (env.AIVISSPEECH_URL ?? "").replace(/\/+$/, "");
    if (aivisSpeechUrl) {
      const url = new URL(aivisSpeechUrl);
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password ||
        url.search ||
        url.hash ||
        url.pathname !== "/"
      ) {
        throw new Error("Invalid AIVISSPEECH_URL: use an HTTP(S) origin without credentials");
      }
    }
    if (telegramLocalFileDirectory && !isAbsolute(telegramLocalFileDirectory)) {
      throw new Error(
        "Invalid environment variable: TELEGRAM_LOCAL_FILE_DIRECTORY must be an absolute path",
      );
    }
    const memorySearchMode = env.MEMORY_SEARCH_MODE ?? "off";
    if (
      memorySearchMode !== "off" &&
      memorySearchMode !== "shadow" &&
      memorySearchMode !== "hybrid"
    ) {
      throw new Error("Invalid MEMORY_SEARCH_MODE: expected off, shadow or hybrid");
    }
    const embeddingUrl = env.MEMORY_EMBEDDING_URL ?? "";
    if (memorySearchMode !== "off" && !URL.canParse(embeddingUrl)) {
      throw new Error("Invalid MEMORY_EMBEDDING_URL: required for shadow and hybrid memory search");
    }
    const memoryEmbeddingUrl = memorySearchMode === "off" ? null : new URL(embeddingUrl);
    if (
      memoryEmbeddingUrl &&
      (!["http:", "https:"].includes(memoryEmbeddingUrl.protocol) ||
        memoryEmbeddingUrl.username ||
        memoryEmbeddingUrl.password ||
        memoryEmbeddingUrl.search ||
        memoryEmbeddingUrl.hash)
    ) {
      throw new Error(
        "Invalid MEMORY_EMBEDDING_URL: use an HTTP(S) endpoint without credentials, query or fragment",
      );
    }
    const proactiveMediumMessageThreshold = parsePositiveIntegerEnv(
      "PROACTIVE_MEDIUM_MESSAGE_THRESHOLD",
      3,
    );
    const proactiveHighMessageThreshold = parsePositiveIntegerEnv(
      "PROACTIVE_HIGH_MESSAGE_THRESHOLD",
      7,
    );
    if (proactiveHighMessageThreshold <= proactiveMediumMessageThreshold) {
      throw new Error(
        "PROACTIVE_HIGH_MESSAGE_THRESHOLD must exceed PROACTIVE_MEDIUM_MESSAGE_THRESHOLD",
      );
    }
    return {
      botUsername: requireEnv("BOT_USERNAME"),
      botPersonaName: process.env.BOT_PERSONA_NAME ?? "にゃる",
      botPersonaFullName: process.env.BOT_PERSONA_FULL_NAME ?? "晴海猫月",
      botPersonaReading: process.env.BOT_PERSONA_READING ?? "はるみ にゃる",
      botApiKey: process.env.BOT_API_KEY!,
      telegramApiRoot,
      aivisSpeechUrl,
      voiceFfmpegPath: env.VOICE_FFMPEG_PATH || "ffmpeg",
      telegramLocalFileDirectory,
      tgAdminUid: process.env.TG_ADMIN_UID!,
      codeactSocketPath: process.env.CODEACT_SOCKET_PATH ?? "",
      tgGroupId: process.env.TG_GROUP_ID!,
      tgDiaryChannelId: process.env.TG_DIARY_CHANNEL_ID ?? "",
      deepseekApiKey: process.env.DEEPSEEK_API_KEY!,
      deepseekBaseUrl: process.env.DEEPSEEK_BASE_URL ?? "https://api.deepseek.com",
      tavilyApiKey: process.env.TAVILY_API_KEY!,
      cfAigToken: process.env.CF_AIG_TOKEN!,
      cfAccountId: process.env.CF_ACCOUNT_ID!,
      cfAigGateway: process.env.CF_AIG_GATEWAY ?? "gem",
      bilibiliSessdata: process.env.BILIBILI_SESSDATA ?? "",
      bilibiliBiliJct: process.env.BILIBILI_BILI_JCT ?? "",
      bilibiliDedeUserId: process.env.BILIBILI_DEDEUSERID ?? "",
      bilibiliRequestTimeoutMs: parsePositiveIntegerEnv("BILIBILI_REQUEST_TIMEOUT_MS", 10_000),
      bilibiliRateLimitMs: parseNumberEnv("BILIBILI_RATE_LIMIT_MS", 500),
      bilibiliCacheSize: parsePositiveIntegerEnv("BILIBILI_CACHE_SIZE", 100),
      videoReadTimeoutMs: parsePositiveIntegerEnv("VIDEO_READ_TIMEOUT_MS", 120_000),
      videoTranscriptMaxChars: parsePositiveIntegerEnv("VIDEO_TRANSCRIPT_MAX_CHARS", 20_000),
      githubToken: process.env.GITHUB_TOKEN ?? "",
      githubRepo: process.env.GITHUB_REPO ?? "",
      githubApiBase: process.env.GITHUB_API_BASE ?? "https://api.github.com",
      githubApiVersion: process.env.GITHUB_API_VERSION ?? "2022-11-28",
      appTimezone: validateTimezone(process.env.APP_TIMEZONE ?? "Asia/Shanghai"),
      logAppName: process.env.LOG_APP_NAME ?? "nyarbot",
      adminDmMinIntervalMs: parseNumberEnv("ADMIN_DM_MIN_INTERVAL_MS", 5_000),
      conversationBufferPath:
        process.env.CONVERSATION_BUFFER_PATH ?? "data/conversation-buffer.json",
      databasePath: process.env.DATABASE_PATH ?? "data/nyarbot.sqlite",
      memorySearchMode,
      memoryEmbeddingUrl,
      memoryEmbeddingModel: env.MEMORY_EMBEDDING_MODEL?.trim() || "bge-m3:567m",
      memoryEmbeddingRevision: env.MEMORY_EMBEDDING_REVISION?.trim() || "1",
      databaseBackupPassphrase: validateBackupPassphrase(requireEnv("DATABASE_BACKUP_PASSPHRASE")),
      databaseBackupSchedule: validateBackupSchedule(
        process.env.DATABASE_BACKUP_SCHEDULE ?? "03:30",
      ),
      databaseBackupPath: process.env.DATABASE_BACKUP_PATH ?? "data/backups",
      proactiveCheckIntervalMs: parseNumberEnv("PROACTIVE_CHECK_INTERVAL_MS", 15_000),
      proactiveWindowMs: parseNumberEnv("PROACTIVE_WINDOW_MS", 3 * 60 * 1000),
      proactiveConfigPath: env.PROACTIVE_CONFIG_PATH || "",
      proactiveMediumMessageThreshold,
      proactiveHighMessageThreshold,
      proactiveMessageDelayMs: parseNumberEnv("PROACTIVE_MESSAGE_DELAY_MS", 400),
      proactiveMaxFailures: parseNumberEnv("PROACTIVE_MAX_FAILURES", 5),
      proactiveCooldownHighMs: parseNumberEnv("PROACTIVE_COOLDOWN_HIGH_MS", 90_000),
      proactiveCooldownMediumMs: parseNumberEnv("PROACTIVE_COOLDOWN_MEDIUM_MS", 120_000),
      proactiveCooldownLowMs: parseNumberEnv("PROACTIVE_COOLDOWN_LOW_MS", 150_000),
      botMessageDelayMs: parseNumberEnv("BOT_MESSAGE_DELAY_MS", 400),
      runtimeInitialDelayMs: parseNumberEnv("RUNTIME_INITIAL_DELAY_MS", 5_000),
      runtimeTypingExtendMs: parseNumberEnv("RUNTIME_TYPING_EXTEND_MS", 5_000),
      runtimeMaxDelayMs: parseNumberEnv("RUNTIME_MAX_DELAY_MS", 30_000),
      runtimeQuietWindowMs: parseNumberEnv("RUNTIME_QUIET_WINDOW_MS", 30_000),
      runtimeHotChatThreshold: parseNumberEnv("RUNTIME_HOT_CHAT_THRESHOLD", 10),
      runtimeQuietDurationMs: parseNumberEnv("RUNTIME_QUIET_DURATION_MS", 180_000),
      runtimeDuplicateTextWindowMs: parseNumberEnv("RUNTIME_DUPLICATE_TEXT_WINDOW_MS", 10_000),
      runtimeUserBurstWindowMs: parseNumberEnv("RUNTIME_USER_BURST_WINDOW_MS", 30_000),
      runtimeUserBurstThreshold: parseNumberEnv("RUNTIME_USER_BURST_THRESHOLD", 8),
      runtimeUserCooldownMs: parseNumberEnv("RUNTIME_USER_COOLDOWN_MS", 60_000),
      runtimeUrlFloodWindowMs: parseNumberEnv("RUNTIME_URL_FLOOD_WINDOW_MS", 60_000),
      runtimeUrlFloodThreshold: parseNumberEnv("RUNTIME_URL_FLOOD_THRESHOLD", 3),
      runtimeMediaFloodWindowMs: parseNumberEnv("RUNTIME_MEDIA_FLOOD_WINDOW_MS", 60_000),
      runtimeMediaFloodThreshold: parseNumberEnv("RUNTIME_MEDIA_FLOOD_THRESHOLD", 5),
      runtimeMediaFloodCooldownMs: parseNumberEnv("RUNTIME_MEDIA_FLOOD_COOLDOWN_MS", 300_000),
      runtimeMaxContextEstTokens: parseNumberEnv("RUNTIME_MAX_CONTEXT_EST_TOKENS", 12_000),
      runtimeWorkingWindowEstTokens: parseNumberEnv("RUNTIME_WORKING_WINDOW_EST_TOKENS", 4_000),
      runtimeMaxRecentEvents: parseNumberEnv("RUNTIME_MAX_RECENT_EVENTS", 120),
      runtimeRetainRecentEvents: parseNumberEnv("RUNTIME_RETAIN_RECENT_EVENTS", 40),
      diaryCheckIntervalMs: parseNumberEnv("DIARY_CHECK_INTERVAL_MS", 60_000),
      wordcloudCheckIntervalMs: parseNumberEnv("WORDCLOUD_CHECK_INTERVAL_MS", 60_000),
      bufferSaveIntervalMs: parseNumberEnv("BUFFER_SAVE_INTERVAL_MS", 300_000),
    } as const;
  } finally {
    process.env = previous;
  }
}

const config = loadConfig(process.env);

export default config;
