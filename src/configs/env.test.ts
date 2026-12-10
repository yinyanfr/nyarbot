import assert from "node:assert/strict";
import test from "node:test";
import { loadConfig } from "./env.js";

const base = {
  BOT_USERNAME: "bot",
  BOT_API_KEY: "token",
  TG_ADMIN_UID: "1",
  TG_GROUP_ID: "-1",
  DEEPSEEK_API_KEY: "key",
  TAVILY_API_KEY: "key",
  CF_AIG_TOKEN: "key",
  CF_ACCOUNT_ID: "account",
  DATABASE_BACKUP_PASSPHRASE: "12345678901234567890",
};

test("loads defaults and explicit overrides", () => {
  const config = loadConfig({ ...base, APP_TIMEZONE: "UTC", DATABASE_BACKUP_SCHEDULE: "23:59" });
  assert.equal(config.appTimezone, "UTC");
  assert.equal(config.databasePath, "data/nyarbot.sqlite");
  assert.equal(config.databaseBackupSchedule, "23:59");
  assert.equal(config.telegramApiRoot, "https://api.telegram.org");
  assert.equal(config.telegramLocalFileDirectory, "");
  assert.equal(config.aivisSpeechUrl, "");
});

test("AivisSpeech endpoint accepts only a configured HTTP origin", () => {
  assert.equal(
    loadConfig({ ...base, AIVISSPEECH_URL: "http://localhost:10101/" }).aivisSpeechUrl,
    "http://localhost:10101",
  );
  for (const url of [
    "file:///tmp",
    "http://user:secret@engine",
    "http://engine/?token=x",
    "http://engine/#x",
    "http://engine/path",
  ])
    assert.throws(() => loadConfig({ ...base, AIVISSPEECH_URL: url }), /AIVISSPEECH_URL/);
  assert.equal(
    loadConfig({ ...base, VOICE_FFMPEG_PATH: "/custom/ffmpeg" }).voiceFfmpegPath,
    "/custom/ffmpeg",
  );
});
test("custom Telegram API configuration validates endpoint and local directory", () => {
  const config = loadConfig({
    ...base,
    TELEGRAM_API_ROOT: "http://telegram-bot-api:8081/",
    TELEGRAM_LOCAL_FILE_DIRECTORY: "/var/lib/telegram-bot-api",
  });
  assert.equal(config.telegramApiRoot, "http://telegram-bot-api:8081");
  assert.equal(config.telegramLocalFileDirectory, "/var/lib/telegram-bot-api");
  for (const root of [
    "file:///tmp/api",
    "http://user:secret@localhost",
    "https://localhost?token=secret",
    "https://localhost/#fragment",
  ]) {
    assert.throws(() => loadConfig({ ...base, TELEGRAM_API_ROOT: root }), /TELEGRAM_API_ROOT/);
  }
  assert.throws(
    () => loadConfig({ ...base, TELEGRAM_LOCAL_FILE_DIRECTORY: "relative/path" }),
    /absolute path/,
  );
});

test("rejects every missing required setting", () => {
  for (const key of Object.keys(base)) {
    const env = { ...base } as NodeJS.ProcessEnv;
    delete env[key];
    assert.throws(() => loadConfig(env), new RegExp(key));
  }
});

test("memory embeddings require an explicit endpoint and mode", () => {
  assert.equal(loadConfig(base).memorySearchMode, "off");
  assert.equal(loadConfig(base).memoryEmbeddingUrl, null);
  assert.throws(() => loadConfig({ ...base, MEMORY_SEARCH_MODE: "yes" }), /MEMORY_SEARCH_MODE/);
  for (const endpoint of [
    "",
    "file:///tmp/model",
    "http://user:pass@ollama/api/embed",
    "http://ollama/api/embed?q=1",
    "http://ollama/api/embed#fragment",
  ]) {
    assert.throws(
      () =>
        loadConfig({
          ...base,
          MEMORY_SEARCH_MODE: "shadow",
          MEMORY_EMBEDDING_URL: endpoint,
        }),
      /MEMORY_EMBEDDING_URL/,
    );
  }
  const enabled = loadConfig({
    ...base,
    MEMORY_SEARCH_MODE: "hybrid",
    MEMORY_EMBEDDING_URL: "http://ollama:11434/api/embed",
  });
  assert.equal(enabled.memoryEmbeddingUrl?.pathname, "/api/embed");
  assert.equal(enabled.memoryEmbeddingModel, "bge-m3:567m");
});

test("validates numeric, timezone, passphrase, and schedule settings", () => {
  assert.throws(() => loadConfig({ ...base, BOT_MESSAGE_DELAY_MS: "-1" }), /non-negative/);
  assert.throws(() => loadConfig({ ...base, BILIBILI_CACHE_SIZE: "1.5" }), /positive integer/);
  assert.throws(() => loadConfig({ ...base, APP_TIMEZONE: "Mars\/Base" }), /IANA timezone/);
  assert.throws(() => loadConfig({ ...base, DATABASE_BACKUP_PASSPHRASE: "short" }), /20/);
  assert.throws(() => loadConfig({ ...base, DATABASE_BACKUP_SCHEDULE: "24:00" }), /HH:mm/);
  assert.equal(loadConfig({ ...base, BOT_MESSAGE_DELAY_MS: "0" }).botMessageDelayMs, 0);
});
