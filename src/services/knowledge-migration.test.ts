import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";
import { closeDatabase, initDatabase } from "./database.js";
import { removeV8Extensions } from "../test-schema-fixture.js";
import { migrateExperienceSchema } from "./experience-schema.js";
import { redistributeLegacyKnowledge, type MigrationManifest } from "./knowledge-migration.js";
import type { KnowledgeRecord } from "../libs/knowledge.js";
import { MemoryBudgetExceededError, saveUserMemorySync } from "./user-memory.js";

beforeEach(() => {
  closeDatabase();
  initDatabase(":memory:");
});
afterEach(closeDatabase);

function fixture(subjectUid = "bot") {
  const db = initDatabase();
  removeV8Extensions(db);
  const source = {
    uid: "1",
    sourceText: "猫开始上高中了",
    sourceEligible: true,
    ts: 100,
    messageId: 1,
  };
  // Only columns needed by evidence validation; no fabricated Telegram delivery.
  db.prepare(
    `INSERT INTO runtime_events
    (firestore_id,chat_id,message_id,uid,kind,name,text,media_refs_json,urls_json,ts,source_json)
    VALUES ('source','-100',1,'1','user_message','user','猫开始上高中了','[]','[]',100,?)`,
  ).run(JSON.stringify(source));
  const record: KnowledgeRecord = {
    id: "school",
    version: 1,
    kind: "event",
    title: "猫上高中",
    summary: "猫开始上高中",
    background: "猫开始上高中",
    keywords: ["高中"],
    confidence: "claim",
    status: "active",
    category: "roleplay",
    subjectUid,
    participants: ["1"],
    startedAt: null,
    endedAt: null,
    aliases: [],
    resolution: null,
    progress: [],
    evidence: [{ eventId: "source", uid: "1", quote: source.sourceText, ts: 100, messageId: 1 }],
    createdAt: 100,
    updatedAt: 100,
  };
  const document = JSON.stringify(record);
  db.prepare("INSERT INTO knowledge_records VALUES (?,?,?,?,?,?,?,?)").run(
    record.id,
    record.kind,
    record.status,
    1,
    100,
    null,
    document,
    "高中",
  );
  db.prepare("INSERT INTO knowledge_revisions VALUES (?,?,?,?)").run(record.id, 1, 100, document);
  migrateExperienceSchema(db);
  const manifest: MigrationManifest = {
    entries: [
      {
        legacyId: "school",
        version: 1,
        sha256: createHash("sha256").update(document).digest("hex"),
        destination: "experience",
        targetId: "school-new",
        reason: "机器人自己的持续上学背景",
      },
    ],
    experiences: [
      {
        id: "school-new",
        legacyIds: ["school"],
        title: "猫上高中",
        summary: "猫开始上高中",
        currentState: "正在上高中",
        continuityNotes: null,
        retentionReason: "遗忘会让猫在之后讨论校园经历时前后矛盾",
        category: "roleplay",
        lifecycle: "ongoing",
        confidence: "claim",
        evidenceEventIds: ["source"],
        keywords: ["高中"],
      },
    ],
    userMemories: [],
  };
  return { db, manifest };
}

function userMemoryFixture() {
  const { db, manifest } = fixture("1");
  db.prepare(
    "INSERT INTO users (firestore_id,uid,nickname,source_json) VALUES ('u','1','user','{}')",
  ).run();
  const userManifest: MigrationManifest = {
    entries: manifest.entries.map((entry) => ({
      ...entry,
      destination: "user_memory",
      targetId: null,
    })),
    experiences: [],
    userMemories: [
      {
        legacyId: "school",
        uid: "1",
        content: "本人开始上高中了",
        exactQuote: "猫开始上高中了",
      },
    ],
  };
  return { db, manifest: userManifest };
}

test("user memory migration preserves the original recording time before compaction", () => {
  const { db, manifest } = userMemoryFixture();
  redistributeLegacyKnowledge(manifest, 200);
  assert.deepEqual(db.prepare("SELECT recorded_at,occurred_at FROM user_memory_records").get(), {
    recorded_at: 100,
    occurred_at: 100,
  });
});

test("migrating an existing user memory does not backdate the duplicate", () => {
  const { db, manifest } = userMemoryFixture();
  const existing = saveUserMemorySync(
    "1",
    {
      content: manifest.userMemories[0]!.content,
      kind: "recent_state",
      importance: 2,
      confidence: "fact",
    },
    [],
    150,
  );
  redistributeLegacyKnowledge(manifest, 200);
  assert.equal(db.prepare("SELECT count(*) FROM user_memory_records").pluck().get(), 1);
  assert.equal(
    db.prepare("SELECT recorded_at FROM user_memory_records WHERE id=?").pluck().get(existing.id),
    150,
  );
});

for (const currentTime of [2000, 40 * 86_400_000]) {
  test(`historical user migration respects recency and retention at ${currentTime} without deleting existing memories`, () => {
    const { db, manifest } = userMemoryFixture();
    for (let i = 0; i < 60; i++) {
      saveUserMemorySync(
        "1",
        {
          content: `近期事实 ${i}`,
          kind: "recent_state",
          importance: 2,
          confidence: "fact",
        },
        [],
        currentTime - 100 + i,
      );
    }
    const before = db.prepare("SELECT * FROM user_memory_records ORDER BY id").all();
    assert.throws(
      () => redistributeLegacyKnowledge(manifest, currentTime),
      MemoryBudgetExceededError,
    );
    assert.deepEqual(db.prepare("SELECT * FROM user_memory_records ORDER BY id").all(), before);
    assert.equal(
      db.prepare("SELECT destination FROM knowledge_legacy_archive").pluck().get(),
      null,
    );
  });
}

test("v8 quarantines old observations with revisions before enabling strict experiences", () => {
  const { db, manifest } = fixture();
  assert.equal(db.prepare("SELECT count(*) FROM knowledge_records").pluck().get(), 0);
  assert.equal(db.prepare("SELECT count(*) FROM knowledge_legacy_archive").pluck().get(), 1);
  assert.match(
    String(db.prepare("SELECT revisions_json FROM knowledge_legacy_archive").pluck().get()),
    /猫开始上高中/,
  );
  const result = redistributeLegacyKnowledge(manifest, 200);
  assert.equal(result.experiences, 1);
  assert.equal(db.prepare("SELECT owner FROM bot_experiences").pluck().get(), "bot");
  assert.equal(db.prepare("SELECT count(*) FROM bot_experience_evidence").pluck().get(), 1);
  assert.equal(db.prepare("SELECT count(*) FROM knowledge_legacy_archive").pluck().get(), 1);
  assert.equal(db.prepare("SELECT count(*) FROM bot_rules").pluck().get(), 0);
  assert.equal(redistributeLegacyKnowledge(manifest, 300).alreadyApplied, true);
  assert.throws(
    () =>
      redistributeLegacyKnowledge({
        ...manifest,
        experiences: [{ ...manifest.experiences[0], summary: "悄悄改写" }],
      }),
    /不同/,
  );
  assert.deepEqual(db.pragma("foreign_key_check"), []);
});

test("manifest rejects omissions, changed versions and sources without partial classification", () => {
  const { db, manifest } = fixture();
  assert.throws(() => redistributeLegacyKnowledge({ ...manifest, entries: [] }), /覆盖/);
  assert.throws(
    () =>
      redistributeLegacyKnowledge({
        ...manifest,
        entries: [{ ...manifest.entries[0], version: 2 }],
      }),
    /校验/,
  );
  assert.throws(
    () =>
      redistributeLegacyKnowledge({
        ...manifest,
        experiences: [{ ...manifest.experiences[0], evidenceEventIds: ["invented"] }],
      }),
    /来源/,
  );
  assert.equal(db.prepare("SELECT count(*) FROM bot_experiences").pluck().get(), 0);
  assert.equal(db.prepare("SELECT destination FROM knowledge_legacy_archive").pluck().get(), null);
});

test("settings and daily observations are archived without silently becoming approved settings", () => {
  const { db, manifest } = fixture();
  const result = redistributeLegacyKnowledge({
    entries: manifest.entries.map((entry) => ({
      ...entry,
      destination: "setting_review",
      targetId: null,
    })),
    experiences: [],
    userMemories: [],
  });
  assert.equal(result.settingReview, 1);
  assert.equal(db.prepare("SELECT count(*) FROM bot_rules").pluck().get(), 0);
  assert.equal(db.prepare("SELECT count(*) FROM bot_experiences").pluck().get(), 0);
});
