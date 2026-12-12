import { createHash, randomUUID } from "node:crypto";
import { z } from "zod/v4";
import { getDatabase } from "./database.js";
import { syncStructuredKnowledge } from "./experience-storage.js";
import { saveUserMemorySync } from "./user-memory.js";
import { isPromptInjectionLike } from "../libs/prompt-safety.js";
import type { KnowledgeRecord } from "../libs/knowledge.js";

const disposition = z.object({
  legacyId: z.string().min(1),
  version: z.number().int().positive(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  destination: z.enum(["experience", "user_memory", "diary_archive", "setting_review"]),
  targetId: z.string().nullable(),
  reason: z.string().min(1).max(500),
});
export const migrationManifestSchema = z.object({
  entries: z.array(disposition),
  experiences: z.array(
    z.object({
      id: z.string().min(1).max(40),
      legacyIds: z.array(z.string()).min(1),
      title: z.string().min(1).max(60),
      summary: z.string().min(1).max(600),
      currentState: z.string().min(1).max(120).nullable(),
      continuityNotes: z.string().max(300).nullable(),
      retentionReason: z.string().min(10).max(300),
      category: z.enum(["roleplay", "real_world"]),
      lifecycle: z.enum(["ongoing", "completed", "cancelled"]),
      confidence: z.enum(["fact", "claim", "inference", "uncertain"]),
      // Explicit selection prevents merged school records importing persona instructions.
      evidenceEventIds: z.array(z.string()).min(1),
      keywords: z.array(z.string().max(20)).max(8),
    }),
  ),
  userMemories: z.array(
    z.object({
      legacyId: z.string(),
      uid: z.string().regex(/^\d+$/u),
      content: z.string().min(1).max(500),
      exactQuote: z.string().min(1).max(300),
    }),
  ),
});
export type MigrationManifest = z.infer<typeof migrationManifestSchema>;

/** Explicit administrator-only maintenance operation. No model or admin-web route calls this. */
export function redistributeLegacyKnowledge(input: unknown, now = Date.now()) {
  const manifest = migrationManifestSchema.parse(input);
  const db = getDatabase();
  return db.transaction(() => {
    const archived = db.prepare("SELECT * FROM knowledge_legacy_archive ORDER BY id").all() as {
      id: string;
      version: number;
      document_json: string;
      destination: string | null;
      target_id: string | null;
      reason: string | null;
      manifest_sha256: string | null;
    }[];
    if (
      new Set(manifest.entries.map((entry) => entry.legacyId)).size !== manifest.entries.length ||
      manifest.entries.length !== archived.length
    )
      throw new Error("迁移清单必须逐条覆盖全部旧事件，不允许遗漏或重复");
    const byId = new Map(archived.map((row) => [row.id, row]));
    const manifestHash = createHash("sha256").update(JSON.stringify(manifest)).digest("hex");
    for (const entry of manifest.entries) {
      const row = byId.get(entry.legacyId);
      if (
        !row ||
        row.version !== entry.version ||
        createHash("sha256").update(row.document_json).digest("hex") !== entry.sha256
      )
        throw new Error(`旧事件已变化或校验失败：${entry.legacyId}`);
    }
    if (archived.some((row) => row.destination !== null)) {
      const same = archived.every((row) => row.manifest_sha256 === manifestHash);
      if (same && archived.every((row) => row.destination !== null))
        return { alreadyApplied: true, archived: archived.length };
      throw new Error("已有不同的迁移结果，禁止覆盖");
    }
    const covered = new Set<string>();
    for (const draft of manifest.experiences) {
      if (db.prepare("SELECT 1 FROM knowledge_records WHERE id=?").get(draft.id))
        throw new Error(`目标经历 ID 已存在：${draft.id}`);
      const originals = draft.legacyIds.map((id) => {
        const entry = manifest.entries.find((item) => item.legacyId === id);
        if (
          !entry ||
          entry.destination !== "experience" ||
          entry.targetId !== draft.id ||
          covered.has(id)
        )
          throw new Error("经历归属或合并关系不一致");
        covered.add(id);
        return JSON.parse(byId.get(id)!.document_json) as KnowledgeRecord;
      });
      if (originals.some((item) => item.subjectUid !== "bot"))
        throw new Error("群友经历不能迁移为猫的经历");
      const evidence = originals
        .flatMap((record) => [
          ...record.evidence,
          ...record.progress.flatMap((update) => update.evidence),
        ])
        .filter((ref) => draft.evidenceEventIds.includes(ref.eventId))
        .filter(
          (ref, i, all) =>
            all.findIndex((other) => other.eventId === ref.eventId && other.quote === ref.quote) ===
            i,
        );
      if (
        draft.evidenceEventIds.some((id) => !evidence.some((ref) => ref.eventId === id)) ||
        !evidence.some((ref) => ref.uid !== "bot")
      )
        throw new Error("经历需要旧档案中可核验的真实用户来源");
      for (const ref of evidence) {
        const raw = db
          .prepare("SELECT source_json FROM runtime_events WHERE firestore_id=?")
          .pluck()
          .get(ref.eventId);
        if (!raw) throw new Error(`缺少原始来源：${ref.eventId}`);
        const source = JSON.parse(String(raw)) as {
          uid: string;
          sourceText?: string;
          sourceEligible?: boolean;
        };
        if (
          source.uid !== ref.uid ||
          !source.sourceEligible ||
          !source.sourceText?.includes(ref.quote)
        )
          throw new Error("原始来源无法核验");
      }
      if (
        isPromptInjectionLike(
          [
            draft.title,
            draft.summary,
            draft.currentState,
            draft.continuityNotes,
            draft.retentionReason,
          ].join("\n"),
        )
      )
        throw new Error("经历不能含注入指令");
      const start = Math.min(...originals.map((record) => record.createdAt));
      const record: KnowledgeRecord = {
        id: draft.id,
        version: 1,
        kind: "event",
        title: draft.title,
        summary: draft.summary,
        background: draft.summary,
        keywords: draft.keywords,
        confidence: draft.confidence,
        status:
          draft.lifecycle === "ongoing"
            ? "active"
            : draft.lifecycle === "cancelled"
              ? "cancelled"
              : "ended",
        category: draft.category,
        subjectUid: "bot",
        lifecycle: draft.lifecycle,
        participants: [...new Set(originals.flatMap((item) => item.participants))].slice(0, 8),
        startedAt: null,
        // No invented completion time: migrated lifecycle is an explicit maintenance classification.
        endedAt: null,
        aliases: [],
        resolution: null,
        evidence,
        progress: [
          {
            id: randomUUID(),
            type: "established",
            confidence: draft.confidence,
            text: draft.summary.slice(0, 300),
            resultingState: draft.currentState,
            evidence,
            recordedAt: start,
          },
        ],
        retentionReason: draft.retentionReason,
        currentState: draft.currentState,
        continuityNotes: draft.continuityNotes,
        validity: "valid",
        pinned: false,
        mergedIntoId: null,
        createdAt: start,
        updatedAt: Math.max(...originals.map((record) => record.updatedAt)),
      };
      const document = JSON.stringify(record);
      const searchText = [
        record.title,
        record.summary,
        record.currentState,
        ...record.keywords,
      ].join("\n");
      db.prepare("INSERT INTO knowledge_records VALUES (?,?,?,?,?,?,?,?)").run(
        record.id,
        record.kind,
        record.status,
        record.version,
        record.updatedAt,
        null,
        document,
        searchText,
      );
      db.prepare("INSERT INTO knowledge_revisions VALUES (?,?,?,?)").run(
        record.id,
        1,
        now,
        document,
      );
      syncStructuredKnowledge(db, record);
    }
    const targets = new Map<string, string>();
    for (const memory of manifest.userMemories) {
      const entry = manifest.entries.find((item) => item.legacyId === memory.legacyId);
      const original = JSON.parse(
        byId.get(memory.legacyId)?.document_json ?? "null",
      ) as KnowledgeRecord | null;
      if (
        !entry ||
        entry.destination !== "user_memory" ||
        covered.has(memory.legacyId) ||
        !original ||
        original.subjectUid !== memory.uid ||
        !original.evidence.some((ref) => ref.uid === memory.uid && ref.quote === memory.exactQuote)
      )
        throw new Error("用户记忆必须保持原主体及本人原话");
      const own = original.evidence.find((ref) => ref.uid === memory.uid)!;
      const saved = saveUserMemorySync(
        memory.uid,
        {
          content: memory.content,
          kind: "recent_state",
          importance: 2,
          confidence: "fact",
          occurredAt: own.ts,
          exactQuote: memory.exactQuote,
        },
        original.evidence.map((ref) => ref.eventId),
        now,
        own.ts,
      );
      targets.set(memory.legacyId, saved.id);
      covered.add(memory.legacyId);
    }
    for (const entry of manifest.entries) {
      if (["experience", "user_memory"].includes(entry.destination) && !covered.has(entry.legacyId))
        throw new Error("目标分类没有对应记录");
      if (
        ["setting_review", "diary_archive"].includes(entry.destination) &&
        entry.targetId !== null
      )
        throw new Error("只归档/待审核条目不能指定生效目标");
      db.prepare(
        `UPDATE knowledge_legacy_archive SET destination=?,target_id=?,reason=?,manifest_sha256=?,migrated_at=? WHERE id=?`,
      ).run(
        entry.destination,
        targets.get(entry.legacyId) ?? entry.targetId,
        entry.reason,
        manifestHash,
        now,
        entry.legacyId,
      );
    }
    return {
      alreadyApplied: false,
      archived: archived.length,
      experiences: manifest.experiences.length,
      userMemories: manifest.userMemories.length,
      settingReview: manifest.entries.filter((entry) => entry.destination === "setting_review")
        .length,
      diaryArchive: manifest.entries.filter((entry) => entry.destination === "diary_archive")
        .length,
    };
  })();
}
