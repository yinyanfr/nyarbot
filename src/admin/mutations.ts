import { z } from "zod/v4";
import config from "../configs/env.js";
import { getDatabase } from "../services/database.js";
import {
  getOrCreateUser,
  updateUserNickname,
  updateUserTimeZone,
  invalidateUserCache,
  createDiaryObservation,
  updateDiaryObservation,
  retractDiaryObservation,
  writeGeneratedDiary,
} from "../services/persistence.js";
import { saveUserMemory, deleteUserMemory } from "../services/user-memory.js";
import { proposeBotRule, retractBotRule, decideBotRule } from "../services/bot-rules.js";
import { knowledgeSnapshot, rememberKnowledge } from "../services/knowledge.js";
import { retractKnowledgeAsAdmin } from "../services/knowledge.js";
import { knowledgeDraftSchema, type KnowledgeRecord } from "../libs/knowledge.js";
import type { DiaryObservationDraft } from "../libs/diary-observations.js";
import { isDiaryBusy } from "../libs/diary.js";
import { requireCurrentRow } from "./database.js";
import { AdminError } from "./security.js";

const text = z.string().trim().min(1);
const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/u)
  .refine((v) => Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v);
const observation = z
  .object({
    event: text.max(2000),
    occurredAt: z.string().max(50).optional(),
    subjectUid: z.string().max(80).optional(),
    subjectName: z.string().max(100).optional(),
    subjectUsername: z.string().max(100).optional(),
    exactQuote: z.string().max(2000).optional(),
    immediateReaction: z.string().max(2000).optional(),
    interpretation: z.string().max(2000).optional(),
    unsaidThought: z.string().max(2000).optional(),
    unresolvedQuestion: z.string().max(2000).optional(),
    confidence: z.enum(["fact", "inference", "uncertain"]).optional(),
    salience: z
      .union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)])
      .optional(),
    tags: z.array(z.string().max(80)).max(12).optional(),
  })
  .strict();
export const mutationSchema = z
  .object({
    table: z.enum([
      "users",
      "user_memory_records",
      "diary",
      "diary_observations",
      "knowledge_records",
      "bot_rules",
    ]),
    action: z.enum(["create", "update", "delete", "approve", "reject"]),
    key: z.record(z.string(), z.union([z.string(), z.number()])).default({}),
    revision: z.string().max(64).default(""),
    data: z.record(z.string(), z.unknown()).default({}),
    confirm: z.literal("确认"),
  })
  .strict();

export async function mutateBusiness(input: unknown, actor: string) {
  if (actor !== config.tgAdminUid) throw new AdminError(403, "仅管理员可修改数据");
  const request = mutationSchema.parse(input);
  const { table, action, data } = request;
  if (["diary", "diary_observations"].includes(table) && isDiaryBusy())
    throw new AdminError(409, "日记生成或发布中，请稍后编辑");
  if ((action === "approve" || action === "reject") && table !== "bot_rules")
    throw new AdminError(400, "仅规则支持审批");
  const db = getDatabase();
  const row =
    action === "create" ? undefined : requireCurrentRow(db, table, request.key, request.revision);
  const id = String(row?.id ?? row?.firestore_id ?? "");
  if (table === "users") {
    if (action === "delete") {
      db.prepare("DELETE FROM users WHERE uid=?").run(row!.uid);
      invalidateUserCache(String(row!.uid));
      return { deleted: true, warning: "用户关联记忆已级联删除；历史群记录保留" };
    }
    const user = z
      .object({
        uid: z.string().regex(/^\d+$/u).max(24),
        nickname: text.max(100),
        timezone: text.max(80),
      })
      .strict()
      .parse(data);
    new Intl.DateTimeFormat("zh-CN", { timeZone: user.timezone }).format();
    if (action === "create" && db.prepare("SELECT 1 FROM users WHERE uid=?").get(user.uid))
      throw new AdminError(409, "用户已存在");
    if (row && row.uid !== user.uid) throw new AdminError(400, "不能更改 UID");
    await getOrCreateUser(user.uid, user.nickname);
    await updateUserNickname(user.uid, user.nickname);
    await updateUserTimeZone(user.uid, user.timezone);
    return { saved: true };
  }
  if (table === "user_memory_records") {
    if (action === "delete")
      return { deleted: await deleteUserMemory(String(row!.subject_uid), id) };
    const memory = z
      .object({
        uid: text.max(24),
        content: text.max(500),
        kind: z.enum(["preference", "background", "project", "recent_state", "interaction"]),
        importance: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
        confidence: z.enum(["fact", "inference", "uncertain"]),
      })
      .strict()
      .parse(data);
    if (row && row.subject_uid !== memory.uid) throw new AdminError(400, "不能更改记忆归属");
    if (!db.prepare("SELECT 1 FROM users WHERE uid=?").get(memory.uid))
      throw new AdminError(400, "用户不存在");
    const { uid, ...draft } = memory;
    return saveUserMemory(
      uid,
      {
        ...draft,
        ...(typeof row?.occurred_at === "number" ? { occurredAt: row.occurred_at } : {}),
        ...(typeof row?.expires_at === "number" ? { expiresAt: row.expires_at } : {}),
        ...(typeof row?.exact_quote === "string" ? { exactQuote: row.exact_quote } : {}),
        ...(typeof row?.reflection === "string" ? { reflection: row.reflection } : {}),
        ...(typeof row?.tags_json === "string"
          ? { tags: JSON.parse(row.tags_json) as string[] }
          : {}),
        ...(row ? { supersedesId: id } : {}),
      },
      [`admin:${actor}`],
    );
  }
  if (table === "diary") {
    if (action === "delete") {
      // Preserve delivery ledgers: deleting them could accidentally republish an already delivered diary.
      if (
        db.prepare("SELECT 1 FROM diary_publications WHERE date=?").get(id) ||
        db.prepare("SELECT 1 FROM diary_notification_deliveries WHERE date=?").get(id)
      )
        throw new AdminError(409, "已发布日记不能删除；可编辑正文但不会自动重新发布");
      db.prepare("DELETE FROM diary WHERE firestore_id=?").run(id);
      return { deleted: true };
    }
    const value = z
      .object({ date, content: text.max(24000) })
      .strict()
      .parse(data);
    if (row && row.date !== value.date) throw new AdminError(400, "不能更改日期");
    if (!row && db.prepare("SELECT 1 FROM diary WHERE firestore_id=?").get(value.date))
      throw new AdminError(409, "该日期已有日记");
    await writeGeneratedDiary(value.date, value.content);
    return { saved: true, warning: "仅更新数据库正文，不会重新发布" };
  }
  if (table === "diary_observations") {
    const patch = observation.parse(action === "delete" ? { event: "撤销" } : data);
    // JSON cannot contain undefined; remove optional schema output explicitly.
    const draft = Object.fromEntries(
      Object.entries(patch).filter(([, value]) => value !== undefined),
    ) as Partial<DiaryObservationDraft>;
    const result =
      action === "delete"
        ? await retractDiaryObservation(id, `管理员 ${actor} 撤销`)
        : row
          ? await updateDiaryObservation(id, draft)
          : await createDiaryObservation({ observation: draft, sourceRefs: [`admin:${actor}`] });
    if ("reason" in result && result.reason) throw new AdminError(400, result.reason);
    return result;
  }
  if (table === "knowledge_records") {
    const previous = row ? (JSON.parse(String(row.document_json)) as KnowledgeRecord) : undefined;
    // Keep verified evidence and version checks; no fabricated group-chat source is introduced.
    if (action === "delete") return retractKnowledgeAsAdmin(id, previous!.version, actor);
    const draft = knowledgeDraftSchema.parse(data);
    if (previous && (draft.id !== previous.id || draft.version !== previous.version))
      throw new AdminError(409, "知识 ID 或版本不一致");
    const scope = knowledgeSnapshot();
    return rememberKnowledge(draft, {
      ...scope,
      sourceIds: draft.evidence.map((ref) => ref.eventId),
    });
  }
  if (table === "bot_rules") {
    if (action === "delete") return { retracted: retractBotRule(id, actor) };
    if (action === "approve" || action === "reject")
      return { decided: decideBotRule(id, action === "approve", actor) };
    const value = z
      .object({
        content: text.max(300),
        reason: text.max(300),
        category: z.enum(["general", "persona"]),
        key: z.string().max(90).optional(),
        operation: z.enum(["override", "supplement"]).optional(),
      })
      .strict()
      .parse(data);
    return proposeBotRule(
      { uid: actor, chatId: config.tgAdminUid, messageId: 0, text: value.content },
      {
        content: value.content,
        reason: value.reason,
        category: value.category,
        quote: value.content,
        ...(value.key !== undefined ? { key: value.key } : {}),
        ...(value.operation !== undefined ? { operation: value.operation } : {}),
        ...(row ? { supersedesId: id } : {}),
      },
    );
  }
  throw new AdminError(400, "不支持的操作");
}
