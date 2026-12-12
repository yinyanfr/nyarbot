import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import Database from "better-sqlite3";
import { removeV8Extensions } from "../test-schema-fixture.js";

Object.assign(process.env, {
  BOT_USERNAME: "test_bot",
  BOT_API_KEY: "test-token",
  TG_ADMIN_UID: "1",
  TG_GROUP_ID: "-100",
  DEEPSEEK_API_KEY: "test",
  TAVILY_API_KEY: "test",
  CF_AIG_TOKEN: "test",
  CF_ACCOUNT_ID: "test",
  DATABASE_BACKUP_PASSPHRASE: "correct horse battery staple",
});

test("database creates, reopens, and enforces the current schema", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "nyarbot-database-test-"));
  const databasePath = path.join(directory, "nested", "nyarbot.sqlite");
  const databaseModule = await import("./database.js");
  const { SCHEMA_VERSION } = await import("./schema-version.js");
  try {
    const database = databaseModule.initDatabase(databasePath);
    assert.equal(database.pragma("user_version", { simple: true }), SCHEMA_VERSION);
    assert.equal(database.pragma("journal_mode", { simple: true }), "wal");
    assert.equal(database.pragma("foreign_keys", { simple: true }), 1);
    assert.equal(
      database
        .prepare("SELECT value FROM schema_metadata WHERE key = 'schema_version'")
        .pluck()
        .get(),
      String(SCHEMA_VERSION),
    );
    assert.equal(
      database
        .prepare("SELECT COUNT(*) FROM sqlite_schema WHERE type = 'table' AND name = 'users'")
        .pluck()
        .get(),
      1,
    );
    assert.equal(
      database
        .prepare(
          "SELECT COUNT(*) FROM sqlite_schema WHERE type = 'table' AND name = 'diary_notification_deliveries'",
        )
        .pluck()
        .get(),
      1,
    );

    database
      .prepare("INSERT INTO users (firestore_id, uid, nickname, source_json) VALUES (?, ?, ?, ?)")
      .run("u1", "u1", "Alice", "{}");
    databaseModule.closeDatabase();
    assert.equal(
      databaseModule.initDatabase(databasePath).prepare("SELECT nickname FROM users").pluck().get(),
      "Alice",
    );
  } finally {
    databaseModule.closeDatabase();
    await rm(directory, { recursive: true, force: true });
  }
});

test("v6 upgrades to v7 without clearing existing runtime state or backfilling knowledge", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "nyarbot-v7-migration-"));
  const databasePath = path.join(directory, "migration.sqlite");
  const databaseModule = await import("./database.js");
  try {
    const db = databaseModule.initDatabase(databasePath);
    db.prepare(
      "INSERT INTO runtime_group VALUES ('group', 'old school story', 123, 1, 100, 100, ?)",
    ).run(JSON.stringify({ summary: "old school story", summaryCursorTs: 123 }));
    removeV8Extensions(db);
    db.exec(
      "DROP TABLE knowledge_embeddings; DROP TABLE knowledge_revisions; DROP TABLE knowledge_records; DROP TABLE knowledge_state",
    );
    db.pragma("user_version = 6");
    db.prepare("UPDATE schema_metadata SET value='6' WHERE key='schema_version'").run();
    databaseModule.closeDatabase();
    const reopened = databaseModule.initDatabase(databasePath);
    assert.equal(reopened.pragma("user_version", { simple: true }), 8);
    assert.equal(
      reopened.prepare("SELECT summary FROM runtime_group").pluck().get(),
      "old school story",
    );
    assert.equal(reopened.prepare("SELECT count(*) FROM knowledge_records").pluck().get(), 0);
    assert.ok(
      (reopened.prepare("SELECT source_floor_ts FROM knowledge_state").pluck().get() as number) > 0,
    );
    assert.equal(reopened.pragma("integrity_check", { simple: true }), "ok");
    assert.deepEqual(reopened.pragma("foreign_key_check"), []);
  } finally {
    databaseModule.closeDatabase();
    await rm(directory, { recursive: true, force: true });
  }
});

test("database adopts legacy metadata and rejects newer schemas", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "nyarbot-schema-test-"));
  const legacyPath = path.join(directory, "legacy.sqlite");
  const newerPath = path.join(directory, "newer.sqlite");
  const databaseModule = await import("./database.js");
  const { SCHEMA_VERSION } = await import("./schema-version.js");
  try {
    const legacy = databaseModule.initDatabase(legacyPath);
    legacy
      .prepare(
        `INSERT INTO diary (firestore_id, date, generated_diary, generated_at, source_json)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run("2026-08-12", "2026-08-12", "existing diary", 123, "{}");
    removeV8Extensions(legacy);
    legacy.exec("DROP TABLE diary_publications; DROP TABLE diary_notification_deliveries");
    legacy.prepare("UPDATE schema_metadata SET value = '1' WHERE key = 'schema_version'").run();
    legacy.pragma("user_version = 1");
    databaseModule.closeDatabase();
    assert.equal(
      databaseModule.initDatabase(legacyPath).pragma("user_version", { simple: true }),
      SCHEMA_VERSION,
    );
    assert.equal(
      databaseModule
        .getDatabase()
        .prepare("SELECT sent_at FROM diary_notification_deliveries WHERE date = ?")
        .pluck()
        .get("2026-08-12"),
      123,
    );
    assert.deepEqual(
      databaseModule
        .getDatabase()
        .prepare("SELECT destination, detail FROM diary_publications ORDER BY destination")
        .all(),
      [
        { destination: "channel", detail: "legacy" },
        { destination: "github", detail: "legacy" },
      ],
    );
    databaseModule.closeDatabase();

    const newer = new Database(newerPath);
    newer.pragma(`user_version = ${SCHEMA_VERSION + 1}`);
    newer.close();
    assert.throws(() => databaseModule.initDatabase(newerPath), /newer than supported version/);
    assert.equal(databaseModule.initDatabase(":memory:").open, true);
  } finally {
    databaseModule.closeDatabase();
    await rm(directory, { recursive: true, force: true });
  }
});

test("v2 memory migration preserves unknown time and minimum importance, is repeatable, and does not invent metadata", async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "nyarbot-memory-migration-"));
  const databasePath = path.join(directory, "legacy.sqlite");
  const databaseModule = await import("./database.js");
  try {
    const old = databaseModule.initDatabase(databasePath);
    old.exec("DROP TABLE diary_publications; DROP TABLE user_memory_records");
    old
      .prepare("INSERT INTO users (firestore_id, uid, nickname, source_json) VALUES (?, ?, ?, ?)")
      .run("firestore-alice", "42", "大姐姐", JSON.stringify({ uid: "42", memories: ["旧事实"] }));
    old
      .prepare("INSERT INTO user_memories (user_firestore_id, position, memory) VALUES (?, ?, ?)")
      .run("firestore-alice", 0, "旧事实");
    old.prepare("UPDATE schema_metadata SET value = '2' WHERE key = 'schema_version'").run();
    removeV8Extensions(old);
    old.pragma("user_version = 2");
    databaseModule.closeDatabase();
    const migrated = databaseModule.initDatabase(databasePath);
    const record = migrated.prepare("SELECT * FROM user_memory_records").get() as Record<
      string,
      unknown
    >;
    assert.equal(record.subject_uid, "42");
    assert.equal(record.content, "旧事实");
    assert.equal(record.importance, 1);
    assert.equal(record.recorded_at, null);
    assert.equal(record.occurred_at, null);
    assert.equal(record.reflection, null);
    assert.equal(record.origin, "legacy");
    assert.equal(migrated.prepare("SELECT COUNT(*) FROM user_memories").pluck().get(), 0);
    assert.ok(
      !String(migrated.prepare("SELECT source_json FROM users").pluck().get()).includes("旧事实"),
    );
    assert.deepEqual(migrated.pragma("foreign_key_check"), []);
    databaseModule.closeDatabase();
    assert.equal(
      databaseModule
        .initDatabase(databasePath)
        .prepare("SELECT COUNT(*) FROM user_memory_records")
        .pluck()
        .get(),
      1,
    );
  } finally {
    databaseModule.closeDatabase();
    await rm(directory, { recursive: true, force: true });
  }
});
