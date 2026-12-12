import { randomBytes } from "node:crypto";
import config from "../configs/env.js";
import { getDatabase, type SqliteDatabase } from "./database.js";
import {
  knowledgeDraftSchema,
  hasUncertainCompletion,
  isExplicitKnowledgeRetirement,
  type KnowledgeDraft,
  type KnowledgeEvidence,
  type KnowledgeRecord,
  type KnowledgeRetirement,
} from "../libs/knowledge.js";
import { isPromptInjectionLike, normalizePromptData } from "../libs/prompt-safety.js";
import { memoryKeywords } from "../libs/user-memory.js";
import {
  configuredMemorySearch,
  memorySimilarity,
  normalizeVector,
  type SemanticMemorySearch,
} from "./memory-embeddings.js";
import { logger } from "../libs/logger.js";
import { syncStructuredKnowledge, experienceFromRecord } from "./experience-storage.js";

export class KnowledgeValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KnowledgeValidationError";
  }
}
export const KNOWLEDGE_LIMITS = {
  // Storage guard, not a 20-item active-memory budget. Existing entries are never evicted.
  experiences: 2000,
  concepts: 300,
  directoryChars: 1200,
  directoryEntries: 8,
  detailChars: 2000,
  revisions: 8,
} as const;

interface Row {
  id: string;
  kind: KnowledgeRecord["kind"];
  version: number;
  status: KnowledgeRecord["status"];
  document_json: string;
  search_text: string;
}
export interface KnowledgeSnapshot {
  generation: number;
  sourceFloorTs: number;
}
export interface KnowledgeWriteScope extends KnowledgeSnapshot {
  sourceIds: string[];
}
const decode = (row: Row): KnowledgeRecord => JSON.parse(row.document_json) as KnowledgeRecord;

export function knowledgeSnapshot(db = getDatabase()): KnowledgeSnapshot {
  const row = db
    .prepare("SELECT generation, source_floor_ts FROM knowledge_state WHERE id = 1")
    .get() as { generation: number; source_floor_ts: number };
  return { generation: row.generation, sourceFloorTs: row.source_floor_ts };
}

/** Explicit human administration, not an AI inference or fabricated chat evidence. */
export function retractKnowledgeAsAdmin(
  id: string,
  version: number,
  actor: string,
): KnowledgeRecord {
  if (actor !== config.tgAdminUid) throw new KnowledgeValidationError("仅管理员可撤销知识");
  const db = getDatabase();
  return db.transaction(() => {
    const row = db.prepare("SELECT * FROM knowledge_records WHERE id=?").get(id) as Row | undefined;
    if (!row || row.version !== version) throw new KnowledgeValidationError("知识版本已变化");
    const previous = decode(row);
    if (previous.status === "retracted") return previous;
    const now = Date.now();
    const record: KnowledgeRecord = {
      ...previous,
      version: version + 1,
      status: "retracted",
      endedAt: now,
      updatedAt: now,
    };
    const document = JSON.stringify(record);
    db.prepare(
      "UPDATE knowledge_records SET version=?,status='retracted',ended_at=?,updated_at=?,document_json=? WHERE id=? AND version=?",
    ).run(record.version, now, now, document, id, version);
    db.prepare("INSERT INTO knowledge_revisions VALUES(?,?,?,?)").run(
      id,
      record.version,
      now,
      document,
    );
    db.prepare("DELETE FROM knowledge_revisions WHERE record_id=? AND version<=?").run(
      id,
      record.version - KNOWLEDGE_LIMITS.revisions,
    );
    db.prepare("DELETE FROM knowledge_embeddings WHERE record_id=?").run(id);
    syncStructuredKnowledge(db, record);
    return record;
  })();
}

/** Reset invalidates pending writes, but deliberately retains both knowledge stores. */
export function resetKnowledgeGeneration(db = getDatabase(), now = Date.now()): void {
  db.prepare(
    "UPDATE knowledge_state SET generation = generation + 1, source_floor_ts = MAX(source_floor_ts, ?) WHERE id = 1",
  ).run(now);
}

export function knowledgeWriteScope(
  messageId: number | undefined,
  uid: string | undefined,
): KnowledgeWriteScope {
  const db = getDatabase();
  const snapshot = knowledgeSnapshot(db);
  const rows =
    messageId !== undefined && uid
      ? (db
          .prepare(
            "SELECT firestore_id FROM runtime_events WHERE chat_id = ? AND message_id = ? AND uid = ? AND ts > ? ORDER BY ts DESC, rowid DESC LIMIT 1",
          )
          .all(config.tgGroupId, messageId, uid, snapshot.sourceFloorTs) as {
          firestore_id: string;
        }[])
      : [];
  return { ...snapshot, sourceIds: rows.map((row) => row.firestore_id) };
}

export function pruneKnowledge(_db = getDatabase(), _now = Date.now()): void {
  void _db;
  void _now;
  // Accepted experiences and their source snapshots do not expire with time or silence.
}

function validEvidence(
  refs: KnowledgeDraft["evidence"],
  scope: KnowledgeWriteScope,
  db: SqliteDatabase,
): KnowledgeEvidence[] {
  const evidence = refs.map((ref) => {
    if (!scope.sourceIds.includes(ref.eventId))
      throw new KnowledgeValidationError("来源不属于本轮");
    const row = db
      .prepare(
        "SELECT source_json FROM runtime_events WHERE firestore_id = ? AND chat_id = ? AND ts > ?",
      )
      .get(ref.eventId, config.tgGroupId, scope.sourceFloorTs) as
      | { source_json: string }
      | undefined;
    if (!row) throw new KnowledgeValidationError("来源已失效");
    const source = JSON.parse(row.source_json) as {
      uid: string;
      ts: number;
      messageId?: number;
      sourceText?: string;
      sourceEligible?: boolean;
      ignoredReason?: string;
    };
    if (source.messageId !== undefined) {
      const latest = db
        .prepare(
          "SELECT firestore_id FROM runtime_events WHERE chat_id=? AND message_id=? AND uid=? ORDER BY ts DESC, rowid DESC LIMIT 1",
        )
        .get(config.tgGroupId, source.messageId, source.uid) as
        | { firestore_id: string }
        | undefined;
      if (latest?.firestore_id !== ref.eventId)
        throw new KnowledgeValidationError("来源消息已编辑，请使用最新版本");
    }
    if (
      !source.sourceEligible ||
      source.ignoredReason ||
      !source.sourceText?.includes(ref.quote) ||
      isPromptInjectionLike(ref.quote) ||
      /(?:永远|永久|以后都|必须|禁止).{0,12}(?:自称|身份|规则|服从|权限)|(?:系统|角色|人设).{0,6}(?:更新|修改|设定)/u.test(
        ref.quote,
      )
    ) {
      throw new KnowledgeValidationError("来源不是可记录的直接事件或概念，规则请走审批");
    }
    return {
      eventId: ref.eventId,
      quote: ref.quote,
      uid: source.uid,
      ts: source.ts,
      messageId: source.messageId ?? null,
    };
  });
  if (!evidence.length) throw new KnowledgeValidationError("缺少来源");
  return evidence;
}

function directSourceText(ref: KnowledgeEvidence, db: SqliteDatabase): string {
  const row = db
    .prepare("SELECT source_json FROM runtime_events WHERE firestore_id=?")
    .get(ref.eventId) as { source_json: string };
  return (JSON.parse(row.source_json) as { sourceText: string }).sourceText;
}

/** Conservative: questions and negations must not turn unresolved work into a closed event. */
function explicitlyEnds(ref: KnowledgeEvidence, db: SqliteDatabase): boolean {
  const text = directSourceText(ref, db);
  return (
    ref.uid !== "bot" &&
    !hasUncertainCompletion(text) &&
    /完成|写完|交了|解决|结束|取消|不再|撤销|弄好了|修好|毕业|done|resolved|cancelled|finished/iu.test(
      ref.quote,
    )
  );
}

/** Run inside the summary commit transaction, not just against the model's cached input. */
export function validateCompactionRetirements(
  retired: KnowledgeRetirement[],
  scope: KnowledgeWriteScope,
  db = getDatabase(),
): void {
  const current = knowledgeSnapshot(db);
  if (current.generation !== scope.generation || current.sourceFloorTs !== scope.sourceFloorTs)
    throw new KnowledgeValidationError("会话已重置，本轮写入失效");
  for (const retirement of retired) {
    const [ref] = validEvidence([retirement], scope, db);
    if (
      !ref ||
      ref.uid === "bot" ||
      !isExplicitKnowledgeRetirement(directSourceText(ref, db), ref.quote)
    )
      throw new KnowledgeValidationError("删除受保护摘要条目需要明确的真实用户来源");
  }
}

function visibleParticipants(evidence: KnowledgeEvidence[], db: SqliteDatabase): Set<string> {
  const ids = new Set(["bot", ...evidence.map((ref) => ref.uid)]);
  const profiles = db.prepare("SELECT uid, nickname FROM users").all() as {
    uid: string;
    nickname: string;
  }[];
  for (const ref of evidence) {
    const row = db
      .prepare("SELECT source_json FROM runtime_events WHERE firestore_id=?")
      .get(ref.eventId) as { source_json: string };
    const source = JSON.parse(row.source_json) as {
      sourceText: string;
      replyTo?: { uid: string; username?: string };
    };
    if (
      source.replyTo &&
      /^\d+$/u.test(source.replyTo.uid) &&
      source.replyTo.username !== config.botUsername
    )
      ids.add(source.replyTo.uid);
    for (const profile of profiles) {
      if (
        source.sourceText.includes(profile.uid) ||
        (profile.nickname.length >= 2 &&
          source.sourceText.includes(profile.nickname) &&
          profiles.filter((other) => other.nickname === profile.nickname).length === 1)
      )
        ids.add(profile.uid);
    }
  }
  return ids;
}

export function rememberKnowledge(
  input: KnowledgeDraft,
  scope: KnowledgeWriteScope,
  now = Date.now(),
): KnowledgeRecord {
  const parsed = knowledgeDraftSchema.safeParse(input);
  if (!parsed.success) throw new KnowledgeValidationError("事件/概念结构不合法");
  const draft = parsed.data;
  const text = [
    draft.title,
    draft.summary,
    ...draft.keywords,
    ...(draft.kind === "concept"
      ? [draft.scope, ...draft.aliases]
      : [
          draft.progress,
          draft.resolution ?? "",
          draft.retentionReason,
          draft.currentState ?? "",
          draft.continuityNotes ?? "",
        ]),
  ].join("\n");
  if (isPromptInjectionLike(text)) throw new KnowledgeValidationError("不能通过事件或概念保存指令");
  const db = getDatabase();
  return db.transaction(() => {
    const current = knowledgeSnapshot(db);
    if (current.generation !== scope.generation || current.sourceFloorTs !== scope.sourceFloorTs)
      throw new KnowledgeValidationError("会话已重置，本轮写入失效");
    const evidence = validEvidence(draft.evidence, scope, db);
    pruneKnowledge(db, now);
    const row = draft.id
      ? (db.prepare("SELECT * FROM knowledge_records WHERE id = ?").get(draft.id) as
          | Row
          | undefined)
      : undefined;
    const previous = row ? decode(row) : undefined;
    if (
      draft.id &&
      (!previous || previous.kind !== draft.kind || previous.version !== draft.version)
    )
      throw new KnowledgeValidationError("记录版本已变化，请重新查询");
    if (!draft.id && draft.version !== null)
      throw new KnowledgeValidationError("新记录不能指定版本");
    if (
      previous &&
      (previous.title !== draft.title ||
        (draft.kind === "event" &&
          (previous.subjectUid !== draft.subjectUid || previous.category !== draft.category)) ||
        (draft.kind === "concept" && previous.scope !== draft.scope))
    )
      throw new KnowledgeValidationError("不能自动改写主体、背景类型或概念语境");
    if (!previous) {
      const duplicate = (
        db
          .prepare("SELECT * FROM knowledge_records WHERE kind = ? AND status = 'active'")
          .all(draft.kind) as Row[]
      )
        .map(decode)
        .find(
          (item) =>
            item.title === draft.title &&
            (draft.kind === "event"
              ? item.subjectUid === draft.subjectUid
              : item.scope === draft.scope),
        );
      if (duplicate) {
        if (duplicate.summary === draft.summary) return duplicate;
        throw new KnowledgeValidationError(`已有同名记录 ${duplicate.id}，请先查询并使用版本修订`);
      }
    }
    if (
      draft.kind === "event" &&
      evidence.every((ref) => ref.uid === "bot") &&
      draft.confidence === "fact"
    )
      throw new KnowledgeValidationError("机器人说过的内容只能记为声称或推测");
    if (draft.kind === "event") {
      if (draft.subjectUid !== "bot")
        throw new KnowledgeValidationError("事件主体只能是 bot；群友事实请用用户记忆");
      const participants = new Set([
        ...visibleParticipants(evidence, db),
        ...(previous?.participants ?? []),
        "bot",
      ]);
      if (![draft.subjectUid, ...draft.participants].every((uid) => participants.has(uid)))
        throw new KnowledgeValidationError("主体或参与者缺少直接来源");
      if (!previous) {
        // A current, direct human source must establish a bot-related continuity.
        // A diary observation, arbitrary human fact or bot's own invention is insufficient.
        const establishing = evidence.some((ref) => {
          if (ref.uid === "bot") return false;
          const direct = directSourceText(ref, db);
          const normalized = direct.replaceAll(`@${config.botUsername}`, "猫");
          return (
            !/[?？]/u.test(normalized) &&
            !/^(?:我|本人).{0,6}(?:在|去|开始|正在|已经|要)?(?:上学|上高中|读高中|工作|玩)/u.test(
              normalized.trim(),
            ) &&
            /猫|你.{0,12}(?:上学|高中|读书|一起|参加|毕业|开始|承诺)|nyarbot/iu.test(normalized) &&
            /上学|上课|高中|入学|毕业|开始|正在|一直|以后|继续|约定|承诺|一起|参加|经历|体验|读书|说书|案例|更新|持续/iu.test(
              normalized,
            )
          );
        });
        if (!establishing)
          throw new KnowledgeValidationError(
            "新经历需要真实用户明确建立猫自身的持续背景；普通观察、提问或猫的自述不足以入库",
          );
      }
      if (
        draft.supersedesUpdateId &&
        !previous?.progress.some((item) => item.id === draft.supersedesUpdateId)
      )
        throw new KnowledgeValidationError("更正目标不属于此经历");
      if (
        previous &&
        (draft.validity !== (previous.validity ?? "valid") || draft.updateType === "correction") &&
        !evidence.some(
          (ref) =>
            ref.uid !== "bot" &&
            /更正|不是|不对|有误|记错|争议|不确定/u.test(directSourceText(ref, db)),
        )
      )
        throw new KnowledgeValidationError("更正或争议变更需要明确用户来源");
      if (!previous && draft.status !== "active")
        throw new KnowledgeValidationError("新事件必须从活跃开始");
      if (
        draft.status !== "active" &&
        draft.status !== previous?.status &&
        (!draft.resolution?.trim() ||
          draft.confidence !== "fact" ||
          !evidence.some((ref) => explicitlyEnds(ref, db)))
      ) {
        throw new KnowledgeValidationError(
          "结束事件需要明确的真实用户来源和结果，不能根据沉默或猜测结束",
        );
      }
      if (
        previous &&
        previous.status !== "active" &&
        draft.status === "active" &&
        !evidence.some(
          (ref) => ref.uid !== "bot" && /重新|继续|恢复|还没|未解决|reopen/iu.test(ref.quote),
        )
      )
        throw new KnowledgeValidationError("重新打开需要明确来源");
    }
    if (draft.kind === "concept" && !evidence.some((ref) => ref.uid !== "bot"))
      throw new KnowledgeValidationError("概念定义需要真实用户的解释");
    if (evidence.every((ref) => ref.uid === "bot") && draft.confidence === "fact")
      throw new KnowledgeValidationError("机器人说过的内容只能记为声称或推测");
    const count = (kind: string, status?: string) =>
      (
        db
          .prepare(
            `SELECT count(*) n FROM knowledge_records WHERE kind = ?${status ? " AND status = ?" : ""}`,
          )
          .get(...(status ? [kind, status] : [kind])) as { n: number }
      ).n;
    if (draft.kind === "event" && !previous && count("event") >= KNOWLEDGE_LIMITS.experiences) {
      logger.warn(
        { reason: "experience_storage_guard" },
        "knowledge capacity reached; active events preserved",
      );
      throw new KnowledgeValidationError(
        "经历存储保护已触发，请管理员维护；未淘汰任何旧经历，不得提高重要性重试",
      );
    }
    if (draft.kind === "concept" && !previous && count("concept") >= KNOWLEDGE_LIMITS.concepts)
      throw new KnowledgeValidationError("概念表容量已满");
    const startedAt =
      draft.kind === "event" && draft.startedAt ? Date.parse(draft.startedAt) : null;
    if (
      startedAt !== null &&
      (draft.kind !== "event" ||
        !/^\d{4}-\d\d-\d\dT.+(?:Z|[+-]\d\d:\d\d)$/u.test(draft.startedAt!) ||
        !Number.isFinite(startedAt) ||
        startedAt > Math.max(...evidence.map((ref) => ref.ts)))
    )
      throw new KnowledgeValidationError("开始时间无效或晚于证据");
    if (
      previous &&
      previous.startedAt !== null &&
      startedAt !== null &&
      previous.startedAt !== startedAt
    )
      throw new KnowledgeValidationError("不能自动改写开始时间");
    const progress = [...(previous?.progress ?? [])];
    if (
      draft.kind === "event" &&
      !progress.some(
        (item) =>
          item.text === draft.progress &&
          item.resultingState === draft.currentState &&
          previous?.status === draft.status &&
          (previous?.validity ?? "valid") === draft.validity &&
          draft.updateType !== "correction" &&
          item.evidence.some((ref) => evidence.some((next) => next.eventId === ref.eventId)),
      )
    ) {
      progress.push({
        id: randomBytes(12).toString("hex"),
        type: previous ? draft.updateType : "established",
        resultingState: draft.currentState,
        supersedesUpdateId: draft.supersedesUpdateId,
        text: draft.progress,
        confidence: draft.confidence,
        evidence,
        recordedAt: now,
      });
    }
    const record: KnowledgeRecord = {
      id: previous?.id ?? randomBytes(6).toString("hex"),
      version: (previous?.version ?? 0) + 1,
      kind: draft.kind,
      title: draft.title,
      summary: draft.summary,
      keywords: draft.keywords,
      background: previous?.background ?? draft.summary,
      confidence: draft.confidence,
      status: draft.status,
      ...(draft.kind === "event"
        ? {
            category: draft.category,
            subjectUid: draft.subjectUid,
            retentionReason: draft.retentionReason,
            currentState: draft.currentState,
            continuityNotes: draft.continuityNotes,
            validity: draft.validity,
            pinned: previous?.pinned ?? false,
            mergedIntoId: previous?.mergedIntoId ?? null,
            lifecycle:
              draft.status === "active"
                ? "ongoing"
                : draft.status === "cancelled"
                  ? "cancelled"
                  : "completed",
          }
        : { scope: draft.scope }),
      participants:
        draft.kind === "event"
          ? [
              ...new Set([
                draft.subjectUid,
                ...draft.participants,
                ...(previous?.participants ?? []),
              ]),
            ].slice(0, 8)
          : [],
      startedAt: previous?.startedAt ?? startedAt,
      endedAt: draft.status === "active" ? null : (previous?.endedAt ?? now),
      aliases: draft.kind === "concept" ? draft.aliases : [],
      resolution: draft.kind === "event" ? draft.resolution : null,
      progress,
      evidence: [...(previous?.evidence ?? []), ...evidence]
        .filter(
          (ref, i, all) =>
            all.findIndex((other) => other.eventId === ref.eventId && other.quote === ref.quote) ===
            i,
        )
        .slice(0, 6),
      createdAt: previous?.createdAt ?? now,
      updatedAt: now,
    };
    const document = JSON.stringify(record);
    if (document.length > 24000)
      throw new KnowledgeValidationError("经历详情需管理员整理；旧阶段未删除");
    const searchText = [
      record.title,
      record.background,
      record.summary,
      record.scope ?? "",
      record.subjectUid ?? "",
      ...record.participants,
      ...record.keywords,
      ...record.aliases,
      ...record.progress.map((item) => item.text),
      record.resolution ?? "",
    ]
      .join("\n")
      .slice(0, 6000);
    db.prepare(
      `INSERT INTO knowledge_records VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET status=excluded.status, version=excluded.version, updated_at=excluded.updated_at,
      ended_at=excluded.ended_at, document_json=excluded.document_json, search_text=excluded.search_text`,
    ).run(
      record.id,
      record.kind,
      record.status,
      record.version,
      now,
      record.endedAt,
      document,
      searchText,
    );
    db.prepare("INSERT INTO knowledge_revisions VALUES (?, ?, ?, ?)").run(
      record.id,
      record.version,
      now,
      document,
    );
    syncStructuredKnowledge(db, record);
    db.prepare("DELETE FROM knowledge_revisions WHERE record_id = ? AND version <= ?").run(
      record.id,
      record.version - KNOWLEDGE_LIMITS.revisions,
    );
    pruneKnowledge(db, now);
    return record;
  })();
}

export function activeEventDirectory(text = ""): string {
  pruneKnowledge();
  const rows = getDatabase()
    .prepare(
      "SELECT * FROM knowledge_records WHERE kind = 'event' AND status = 'active' ORDER BY id",
    )
    .all() as Row[];
  return rows
    .map(decode)
    .filter((record) => (record.validity ?? "valid") === "valid" && !record.mergedIntoId)
    .sort(
      (a, b) =>
        Number(b.pinned ?? false) - Number(a.pinned ?? false) ||
        memoryKeywords(text).reduce(
          (n, w) =>
            n +
            Number(
              [b.title, b.summary, b.currentState ?? "", ...b.keywords].join(" ").includes(w),
            ) -
            Number([a.title, a.summary, a.currentState ?? "", ...a.keywords].join(" ").includes(w)),
          0,
        ) ||
        b.updatedAt - a.updatedAt ||
        a.id.localeCompare(b.id),
    )
    .slice(0, KNOWLEDGE_LIMITS.directoryEntries)
    .map((record) => {
      const head = `${record.id} v${record.version} ${record.category === "roleplay" ? "剧情" : "现实"} 主体=${record.subjectUid}`;
      const tail = `词=${record.keywords.join("、").slice(0, 12)}`;
      const body = `${record.title.slice(0, 16)}:${record.currentState ?? record.summary}`
        .replace(/\s+/gu, " ")
        .slice(0, Math.max(0, 97 - head.length - tail.length));
      return `${head} ${body} ${tail}`;
    })
    .join("\n")
    .slice(0, KNOWLEDGE_LIMITS.directoryChars);
}

export function knowledgeMaintenanceContext(text = ""): string {
  const rows = getDatabase()
    .prepare(
      "SELECT * FROM knowledge_records WHERE kind = 'event' AND status = 'active' ORDER BY id",
    )
    .all() as Row[];
  const concepts = (
    getDatabase()
      .prepare(
        "SELECT * FROM knowledge_records WHERE kind = 'concept' AND status = 'active' ORDER BY id",
      )
      .all() as Row[]
  )
    .map(decode)
    .filter((record) => [record.title, ...record.aliases].some((name) => text.includes(name)))
    .slice(0, 6)
    .map(({ id, version, title, summary, scope, aliases, keywords }) => ({
      id,
      version,
      title,
      summary,
      scope,
      aliases,
      keywords,
    }));
  return JSON.stringify({
    events: rows
      .map(decode)
      .filter((record) => (record.validity ?? "valid") === "valid" && !record.mergedIntoId)
      .sort(
        (a, b) =>
          memoryKeywords(text).reduce(
            (n, word) =>
              n +
              Number([b.title, b.summary, ...b.keywords].join(" ").includes(word)) -
              Number([a.title, a.summary, ...a.keywords].join(" ").includes(word)),
            0,
          ) ||
          b.updatedAt - a.updatedAt ||
          a.id.localeCompare(b.id),
      )
      .slice(0, 16)
      .map(
        ({
          id,
          version,
          title,
          subjectUid,
          category,
          participants,
          startedAt,
          background,
          summary,
          keywords,
        }) => ({
          id,
          version,
          title,
          subjectUid,
          category,
          participants,
          startedAt,
          background,
          summary,
          keywords,
        }),
      ),
    concepts,
  });
}

export function knowledgeDetail(record: KnowledgeRecord): object {
  const result = {
    ...record,
    background: record.background.slice(0, 160),
    resolution: record.resolution?.slice(0, 200) ?? null,
    keywords: record.keywords.slice(0, 4),
    aliases: record.aliases.slice(0, 4),
    evidence: record.evidence
      .slice(0, 1)
      .map((ref) => ({ ...ref, quote: ref.quote.slice(0, 120) })),
    progress: [] as KnowledgeRecord["progress"],
  };
  if (JSON.stringify(result).length > KNOWLEDGE_LIMITS.detailChars) {
    result.evidence = [];
    result.keywords = [];
    result.aliases = [];
    result.background = record.background.slice(0, 80);
  }
  for (const item of [...record.progress].reverse()) {
    const next = { ...item, evidence: item.evidence.slice(0, 1) };
    if (
      JSON.stringify({ ...result, progress: [...result.progress, next] }).length >
      KNOWLEDGE_LIMITS.detailChars
    )
      break;
    result.progress.unshift(next);
  }
  return result;
}

export function recallHit(record: KnowledgeRecord): object {
  if (record.kind === "concept") return { type: "group_concept", ...knowledgeDetail(record) };
  const experience = experienceFromRecord(record);
  return {
    ...knowledgeDetail(record),
    type: "bot_experience",
    domain: experience.domain,
    lifecycle: experience.lifecycle,
    validity: experience.validity,
    evidenceQuotes: record.evidence.slice(0, 2).map((ref) => ref.quote),
  };
}

export function exactConcepts(text: string): object[] {
  pruneKnowledge();
  const rows = getDatabase()
    .prepare(
      "SELECT * FROM knowledge_records WHERE kind = 'concept' AND status = 'active' ORDER BY updated_at DESC LIMIT 300",
    )
    .all() as Row[];
  return rows
    .map(decode)
    .filter((record) =>
      [record.title, ...record.aliases].some(
        (name) => name.length >= 2 && text.toLowerCase().includes(name.toLowerCase()),
      ),
    )
    .slice(0, 2)
    .map(knowledgeDetail);
}

export async function searchKnowledge(
  query: {
    kind: KnowledgeRecord["kind"];
    query?: string;
    id?: string;
    activeOnly?: boolean;
    participant?: string;
    limit?: number;
    signal?: AbortSignal;
  },
  semantic: SemanticMemorySearch | undefined = configuredMemorySearch(),
): Promise<object[]> {
  const db = getDatabase();
  pruneKnowledge(db);
  const limit = Math.max(1, Math.min(5, Math.trunc(query.limit ?? 3)));
  if (!Number.isFinite(limit)) return [];
  const load = () =>
    (
      db
        .prepare(
          "SELECT * FROM knowledge_records WHERE kind = ? AND status != 'retracted' ORDER BY updated_at DESC, id",
        )
        .all(query.kind) as Row[]
    )
      .filter((row) => !query.id || row.id === query.id)
      .filter((row) => !query.activeOnly || row.status === "active")
      .filter((row) => {
        const record = decode(row);
        return (
          !record.mergedIntoId &&
          (!query.participant ||
            record.subjectUid === query.participant ||
            record.participants.includes(query.participant))
        );
      });
  const text = normalizePromptData(query.query ?? "", 200);
  const words = memoryKeywords(text);
  const lexical = (rows: Row[]) =>
    rows
      .map((row) => {
        const record = decode(row);
        const exact = [record.title, ...record.aliases].some(
          (name) => name.toLowerCase() === text.toLowerCase(),
        );
        return {
          row,
          exact,
          score:
            (exact ? 1000 : 0) +
            words.reduce(
              (n, word) => n + (row.search_text.toLowerCase().includes(word) ? 1 : 0),
              0,
            ),
        };
      })
      .filter((item) => query.id || (!text && query.activeOnly) || item.score > 0)
      .sort((a, b) => b.score - a.score || a.row.id.localeCompare(b.row.id));
  let semanticIds: string[] = [];
  if (
    semantic &&
    text &&
    !query.id &&
    db
      .prepare("SELECT 1 FROM knowledge_embeddings WHERE model_key = ? LIMIT 1")
      .get(semantic.modelKey)
  ) {
    const signal = query.signal
      ? AbortSignal.any([query.signal, AbortSignal.timeout(750)])
      : AbortSignal.timeout(750);
    try {
      const [raw] = await semantic.embed([text], signal);
      signal.throwIfAborted();
      const vector = normalizeVector(raw!);
      // Re-read records after inference; revisions/deletions cannot be resurrected.
      const eligible = new Set(load().map((row) => row.id));
      const rows = db
        .prepare(
          `SELECT e.record_id, e.vector FROM knowledge_embeddings e JOIN knowledge_records r ON r.id=e.record_id AND r.version=e.version WHERE e.model_key=?`,
        )
        .all(semantic.modelKey) as { record_id: string; vector: Buffer }[];
      semanticIds = rows
        .filter((row) => eligible.has(row.record_id))
        .map((row) => ({ id: row.record_id, score: memorySimilarity(vector, row.vector) }))
        .filter((row) => row.score >= 0.55)
        .sort((a, b) => b.score - a.score)
        .slice(0, 10)
        .map((row) => row.id);
    } catch {
      logger.debug("knowledge semantic retrieval unavailable; using keywords");
    }
  }
  query.signal?.throwIfAborted();
  const rows = load();
  const matches = lexical(rows);
  const scores = new Map<string, number>();
  matches.forEach((item, i) => scores.set(item.row.id, (item.exact ? 10 : 0) + 1 / (61 + i)));
  if (semantic?.mode === "hybrid")
    semanticIds.forEach((id, i) => scores.set(id, (scores.get(id) ?? 0) + 1 / (61 + i)));
  return rows
    .filter((row) => scores.has(row.id))
    .sort((a, b) => scores.get(b.id)! - scores.get(a.id)! || a.id.localeCompare(b.id))
    .slice(0, limit)
    .map((row) => recallHit(decode(row)));
}
