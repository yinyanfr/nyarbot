import { randomUUID } from "node:crypto";
import config from "../configs/env.js";
import type { SqliteDatabase } from "./database.js";
import type { BotExperience, KnowledgeRecord } from "../libs/knowledge.js";

export function experienceFromRecord(record: KnowledgeRecord): BotExperience {
  return {
    id: record.id,
    version: record.version,
    owner: "bot",
    domain: record.category === "roleplay" ? "shared_story" : "real_world",
    title: record.title,
    background: record.background,
    summary: record.summary,
    currentState: record.currentState ?? null,
    continuityNotes: record.continuityNotes ?? null,
    participants: record.participants,
    aliases: record.aliases,
    keywords: record.keywords,
    lifecycle:
      record.lifecycle ??
      (record.status === "active"
        ? "ongoing"
        : record.status === "cancelled"
          ? "cancelled"
          : "completed"),
    validity: record.status === "retracted" ? "retracted" : (record.validity ?? "valid"),
    startedAt: record.startedAt,
    endedAt: record.endedAt,
    retentionReason: record.retentionReason ?? "",
    pinned: record.pinned ?? false,
    mergedIntoId: record.mergedIntoId ?? null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/** Called in the same transaction as the search projection and revision write. */
export function syncStructuredKnowledge(db: SqliteDatabase, record: KnowledgeRecord): void {
  if (record.kind === "concept") {
    db.prepare(
      `INSERT INTO group_concepts VALUES (?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET version=excluded.version,definition=excluded.definition,
      aliases_json=excluded.aliases_json,keywords_json=excluded.keywords_json,status=excluded.status,
      updated_at=excluded.updated_at`,
    ).run(
      record.id,
      record.version,
      record.title,
      record.scope,
      record.summary,
      JSON.stringify(record.aliases),
      JSON.stringify(record.keywords),
      record.status,
      null,
      record.createdAt,
      record.updatedAt,
    );
    return;
  }
  const item = experienceFromRecord(record);
  db.prepare(
    `INSERT INTO bot_experiences VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(id) DO UPDATE SET version=excluded.version,summary=excluded.summary,
    current_state=excluded.current_state,continuity_notes=excluded.continuity_notes,
    participants_json=excluded.participants_json,keywords_json=excluded.keywords_json,
    lifecycle=excluded.lifecycle,validity=excluded.validity,started_at=excluded.started_at,ended_at=excluded.ended_at,
    retention_reason=excluded.retention_reason,pinned=excluded.pinned,merged_into_id=excluded.merged_into_id,
    updated_at=excluded.updated_at`,
  ).run(
    item.id,
    item.version,
    item.owner,
    item.domain,
    item.title,
    item.background,
    item.summary,
    item.currentState,
    item.continuityNotes,
    JSON.stringify(item.participants),
    JSON.stringify(item.aliases),
    JSON.stringify(item.keywords),
    item.lifecycle,
    item.validity,
    item.startedAt,
    item.endedAt,
    item.retentionReason,
    Number(item.pinned),
    item.mergedIntoId,
    item.createdAt,
    item.updatedAt,
  );
  // Updates are append-only. No rolling tail can erase the beginning of an experience.
  for (const [index, update] of record.progress.entries()) {
    if (!update.id) throw new Error("Experience update needs a stable ID");
    const inserted = db
      .prepare(
        `INSERT OR IGNORE INTO bot_experience_updates VALUES (?,?,?,?,?,?,?,?)
      `,
      )
      .run(
        update.id,
        item.id,
        update.type ?? (index === 0 ? "established" : "progress"),
        update.text,
        update.resultingState ?? null,
        null,
        update.recordedAt,
        update.supersedesUpdateId ?? null,
      );
    if (!inserted.changes) continue;
    for (const ref of update.evidence) {
      db.prepare(`INSERT INTO bot_experience_evidence VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(
        randomUUID(),
        item.id,
        update.id,
        ref.uid === "bot" ? "delivered_bot_message" : "user_message",
        ref.eventId,
        config.tgGroupId,
        ref.messageId,
        ref.uid,
        ref.quote,
        ref.ts,
        update.type === "correction"
          ? "corrects"
          : item.validity === "disputed"
            ? "disputes"
            : index === 0
              ? "establishes"
              : "supports",
      );
    }
  }
}
