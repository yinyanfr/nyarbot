import { createServer, type IncomingMessage } from "node:http";
import { chmod, lstat, readFile, unlink } from "node:fs/promises";
import { timingSafeEqual, randomUUID } from "node:crypto";
import Database from "better-sqlite3";
import { z } from "zod/v4";
import config from "../configs/env.js";
import { getDatabase } from "../services/database.js";
import { groupRuntime } from "../libs/group-runtime.js";
import { getProactiveHealthSnapshot } from "../libs/proactive.js";
import { generateDiaryForDate, retryAndPublishDiary } from "../libs/diary.js";
import { generateWordcloudPreviewForDateWithRetry } from "../libs/wordcloud.js";
import { clearHistory } from "../libs/conversation-buffer.js";
import { resetRuntimeConversationSummary } from "../services/persistence.js";
import { voiceService, validateVoice } from "../libs/voice.js";
import { indexKnowledgeBatch } from "../services/knowledge-index.js";
import { configuredMemorySearch } from "../services/memory-embeddings.js";
import { todayDateStr, dateRangeForTimezone } from "../libs/time.js";
import { getAdminLogs } from "./logs.js";
import { AdminError, verifyTelegramLogin } from "./security.js";
import { browseTable, describeTables } from "./database.js";
import { mutateBusiness } from "./mutations.js";
import { logger } from "../libs/logger.js";

export interface AdminControls {
  setProactivePaused(paused: boolean): void;
  isProactivePaused(): boolean;
  backup(): Promise<unknown>;
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64_000) throw new AdminError(413, "请求过大");
    chunks.push(Buffer.from(chunk));
  }
  try {
    return z.record(z.string(), z.unknown()).parse(JSON.parse(Buffer.concat(chunks).toString()));
  } catch {
    throw new AdminError(400, "JSON 无效");
  }
}

/** Opt-in only. Never starts a second bot, exposes a TCP port, or opens Docker access. */
export async function startAdminServer(controls: AdminControls, now = Date.now) {
  const socket = process.env.ADMIN_SOCKET_PATH;
  if (!socket) return undefined;
  const key = (await readFile(process.env.ADMIN_SOCKET_KEY_FILE ?? "", "utf8")).trim();
  if (!/^[a-f0-9]{64}$/u.test(key)) throw new Error("Invalid admin socket key");
  const audit = new Database(process.env.ADMIN_AUDIT_PATH ?? "data/admin-audit.sqlite");
  audit.pragma("journal_mode=WAL");
  audit.exec(`
    CREATE TABLE IF NOT EXISTS audit (
      id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, actor TEXT NOT NULL,
      action TEXT NOT NULL, target TEXT NOT NULL, result TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS jobs (
      id TEXT PRIMARY KEY, ts INTEGER NOT NULL, actor TEXT NOT NULL,
      action TEXT NOT NULL, status TEXT NOT NULL, result TEXT
    );
    UPDATE jobs SET status='interrupted', result='服务已重启，请先核对外部交付结果再重试' WHERE status='running';
  `);
  let running: Promise<unknown> | undefined;
  let stopping = false;
  let lastJobAt = 0;
  const log = (actor: string, action: string, target: string, result: string) =>
    audit
      .prepare("INSERT INTO audit(ts,actor,action,target,result) VALUES(?,?,?,?,?)")
      .run(Date.now(), actor, action.slice(0, 100), target.slice(0, 200), result.slice(0, 500));
  const taskSchema = z
    .object({
      action: z.enum([
        "pause",
        "resume",
        "diary-preview",
        "diary-publish",
        "wordcloud",
        "backup",
        "voice",
        "index",
        "reset",
        "diagnostics",
      ]),
      confirm: z.literal("确认"),
      date: z.string().optional(),
      destination: z.enum(["channel", "github"]).optional(),
      text: z.string().max(120).optional(),
      style: z.enum(["ノーマル", "あまあま", "せつなめ", "ねむたい"]).optional(),
    })
    .strict();
  async function executeTask(input: z.infer<typeof taskSchema>) {
    const date = input.date ?? todayDateStr();
    if (!dateRangeForTimezone(date, config.appTimezone)) throw new AdminError(400, "日期无效");
    switch (input.action) {
      case "pause":
        controls.setProactivePaused(true);
        return { paused: true };
      case "resume":
        controls.setProactivePaused(false);
        return { paused: false };
      case "diary-preview":
        return { text: await generateDiaryForDate(date) };
      case "diary-publish": {
        if (!input.date) throw new AdminError(400, "补发必须明确选择日期");
        const result = await retryAndPublishDiary(date, input.destination);
        if (!["published", "already_generated"].includes(result))
          throw new AdminError(409, `日记补发未完成：${result}`);
        return { result };
      }
      case "wordcloud": {
        const result = await generateWordcloudPreviewForDateWithRetry(date);
        if (!result) throw new AdminError(400, "没有足够素材");
        return { text: result.caption, image: result.image.toString("base64") };
      }
      case "backup":
        return controls.backup();
      case "voice": {
        let audio: { data: string; duration: number } | undefined;
        const result = await voiceService.dispatch({
          intent: validateVoice({
            text: input.text ?? "こんにちは、コハクです。",
            style: input.style ?? "ノーマル",
            mode: "repeat",
          }),
          messages: [],
          repeatAllowed: true,
          requested: true,
          send: async (value) => {
            audio = { data: value.data.toString("base64"), duration: value.duration };
          },
        });
        if (!result || !audio) throw new AdminError(409, "语音不可用、冷却中或合成失败");
        return { text: result, audio };
      }
      case "index": {
        const search = configuredMemorySearch();
        if (!search) throw new AdminError(400, "语义索引未启用");
        return {
          indexed: await indexKnowledgeBatch(getDatabase(), search, AbortSignal.timeout(60_000)),
        };
      }
      case "reset":
        if (groupRuntime.getStatusSnapshot().running || groupRuntime.getStatusSnapshot().debouncing)
          throw new AdminError(409, "机器人正忙，请稍后重试");
        clearHistory(config.tgGroupId);
        await resetRuntimeConversationSummary();
        return { reset: true };
      case "diagnostics":
        return {
          database: getDatabase().pragma("quick_check", { simple: true }),
          runtime: groupRuntime.getStatusSnapshot(),
          proactive: getProactiveHealthSnapshot(),
          voiceConfigured: Boolean(config.aivisSpeechUrl),
          memorySearchMode: config.memorySearchMode,
        };
    }
  }
  const server = createServer(async (req, res) => {
    res.setHeader("content-type", "application/json; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    let actor = "";
    let operation = "";
    try {
      const supplied = Buffer.from(req.headers.authorization ?? "");
      const expected = Buffer.from(`Bearer ${key}`);
      if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected))
        throw new AdminError(401, "无权访问");
      if (stopping) throw new AdminError(503, "服务关闭中");
      if (req.method !== "POST" || req.url !== "/rpc") throw new AdminError(404, "接口不存在");
      const input = await body(req);
      operation = String(input.operation);
      if (operation === "login") {
        const user = verifyTelegramLogin(input.data, config.botApiKey);
        res.end(
          JSON.stringify({ ...user, role: user.id === config.tgAdminUid ? "admin" : "user" }),
        );
        return;
      }
      if (operation === "public-config") {
        res.end(JSON.stringify({ botUsername: config.botUsername }));
        return;
      }
      actor = String(input.actor ?? "");
      if (actor !== config.tgAdminUid) throw new AdminError(403, "仅管理员可访问");
      let result: unknown;
      switch (operation) {
        case "status": {
          const db = getDatabase();
          result = {
            version: "1.3.0",
            uptime: process.uptime(),
            memory: process.memoryUsage().rss,
            time: Date.now(),
            timezone: config.appTimezone,
            runtime: groupRuntime.getStatusSnapshot(),
            proactive: getProactiveHealthSnapshot(),
            proactivePaused: controls.isProactivePaused(),
            taskRunning: Boolean(running),
            metrics: db
              .prepare(
                `SELECT strftime('%Y-%m-%dT%H:00:00Z', started_at/1000, 'unixepoch') hour,
              count(*) turns, sum(input_tokens) input, sum(output_tokens) output,
              sum(cached_input_tokens) cached, avg(latency_ms) latency,
              sum(CASE WHEN error IS NOT NULL THEN 1 ELSE 0 END) errors
              FROM runtime_turns WHERE started_at > ? GROUP BY hour ORDER BY hour`,
              )
              .all(Date.now() - 86_400_000),
          };
          break;
        }
        case "tables":
          result = describeTables(getDatabase());
          break;
        case "browse":
          result = browseTable(
            getDatabase(),
            String(input.table),
            new URLSearchParams(String(input.query ?? "")),
          );
          break;
        case "logs":
          result = getAdminLogs(Number(input.after) || 0);
          break;
        case "audit":
          result = audit.prepare("SELECT * FROM audit ORDER BY id DESC LIMIT 200").all();
          break;
        case "jobs":
          result = audit
            .prepare(
              "SELECT id,ts,actor,action,status,NULL AS result FROM jobs ORDER BY ts DESC LIMIT 30",
            )
            .all();
          break;
        case "job":
          result =
            audit.prepare("SELECT * FROM jobs WHERE id=?").get(String(input.id ?? "")) ?? null;
          break;
        case "mutate":
          if (running) throw new AdminError(409, "后台任务正在执行，请稍后编辑");
          log(
            actor,
            operation,
            JSON.stringify({
              table: (input.data as { table?: string })?.table,
              key: (input.data as { key?: object })?.key,
              fields: Object.keys((input.data as { data?: object })?.data ?? {}),
            }),
            "requested",
          );
          running = mutateBusiness(input.data, actor);
          try {
            result = await running;
            log(
              actor,
              operation,
              String((input.data as { table?: string })?.table ?? ""),
              "success",
            );
          } finally {
            running = undefined;
          }
          break;
        case "task": {
          const data = taskSchema.parse(input.data);
          if (running || now() - lastJobAt < 2000)
            throw new AdminError(409, "任务执行中或操作过于频繁");
          const id = randomUUID();
          lastJobAt = now();
          audit
            .prepare("INSERT INTO jobs VALUES(?,?,?,?,?,NULL)")
            .run(id, lastJobAt, actor, data.action, "running");
          log(actor, data.action, data.date ?? "", "started");
          running = Promise.resolve()
            .then(() => executeTask(data))
            .then((value) => {
              audit
                .prepare("UPDATE jobs SET status='success', result=? WHERE id=?")
                .run(JSON.stringify(value ?? null), id);
              log(actor, data.action, data.date ?? "", "success");
            })
            .catch((error: unknown) => {
              const reason = error instanceof AdminError ? error.message : "内部服务错误";
              logger.error(
                { err: error, jobId: id, action: data.action },
                `admin task failed: ${reason}`,
              );
              audit
                .prepare("UPDATE jobs SET status='failed', result=? WHERE id=?")
                .run(`执行失败：${reason}（任务 ${id}）；交付类任务重试前请核对发布状态`, id);
              log(actor, data.action, data.date ?? "", "failed");
            })
            .finally(() => {
              running = undefined;
            });
          // Bounded history, including voice/image results.
          audit
            .prepare(
              "DELETE FROM jobs WHERE id NOT IN (SELECT id FROM jobs ORDER BY ts DESC LIMIT 30)",
            )
            .run();
          result = { id };
          break;
        }
        default:
          throw new AdminError(404, "接口不存在");
      }
      res.end(JSON.stringify(result));
    } catch (error) {
      if (actor === config.tgAdminUid && ["mutate", "task"].includes(operation))
        log(actor, operation, "", "rejected");
      res.statusCode =
        error instanceof AdminError ? error.status : error instanceof z.ZodError ? 400 : 500;
      res.end(
        JSON.stringify({
          error: error instanceof AdminError ? error.message : "请求失败，请检查参数或服务状态",
        }),
      );
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;
  const existing = await lstat(socket).catch(() => undefined);
  if (existing) {
    if (!existing.isSocket()) throw new Error("Admin socket path is not a socket");
    await unlink(socket);
  }
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(socket, () => {
      server.off("error", reject);
      resolve();
    });
  });
  await chmod(socket, 0o660);
  return {
    async close() {
      stopping = true;
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await running;
      audit.close();
      await unlink(socket).catch(() => undefined);
    },
  };
}
