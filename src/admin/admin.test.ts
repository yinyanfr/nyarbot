import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";
import { initDatabase, closeDatabase, getDatabase } from "../services/database.js";
import { verifyTelegramLogin, revision } from "./security.js";
import { browseTable, describeTables, requireCurrentRow } from "./database.js";
import { mutateBusiness } from "./mutations.js";
import { getOrCreateUser, markDiaryNotificationSent } from "../services/persistence.js";
import { adminLogStream, getAdminLogs } from "./logs.js";
import { knowledgeSnapshot } from "../services/knowledge.js";

beforeEach(() => initDatabase(":memory:"));
afterEach(() => closeDatabase());
function signed(data: Record<string, unknown>) {
  const check = Object.keys(data)
    .sort()
    .map((key) => `${key}=${data[key]}`)
    .join("\n");
  return {
    ...data,
    hash: createHmac("sha256", createHash("sha256").update("test-token").digest())
      .update(check)
      .digest("hex"),
  };
}
test("legacy Telegram authentication validates signatures, strict fields and freshness", () => {
  const now = Date.now();
  const data = signed({
    id: 1,
    first_name: "猫",
    auth_date: Math.floor(now / 1000),
    username: "cat",
    photo_url: "https://example.com/a",
  });
  assert.equal(verifyTelegramLogin(data, "test-token", now).id, "1");
  assert.throws(() => verifyTelegramLogin({ ...data, id: 2 }, "test-token", now), /签名/);
  assert.throws(() => verifyTelegramLogin(data, "wrong-token", now), /签名/);
  assert.throws(() => verifyTelegramLogin(data, "test-token", now + 301000), /时间/);
  assert.throws(() => verifyTelegramLogin(data, "test-token", now - 31000), /时间/);
  assert.throws(() => verifyTelegramLogin({ ...data, role: "admin" }, "test-token", now), /未知/);
  for (const value of [
    null,
    [],
    "x",
    { id: -1 },
    { ...data, hash: "a" },
    { ...data, first_name: [] },
  ])
    assert.throws(() => verifyTelegramLogin(value, "test-token", now));
});
test("table browser bounds pages, handles composite keys and rejects SQL identifiers", async () => {
  await getOrCreateUser("101", "test 100%_'");
  const db = getDatabase();
  const page = browseTable(
    db,
    "users",
    new URLSearchParams({ search: "100%_'", sort: "nickname", direction: "asc", size: "999" }),
  );
  assert.equal(page.total, 1);
  assert.equal(page.size, 100);
  const row = page.rows[0]!;
  assert.equal(requireCurrentRow(db, "users", { firestore_id: "101" }, row.revision).uid, "101");
  assert.throws(() => requireCurrentRow(db, "users", {}, row.revision), /主键/);
  assert.throws(() => requireCurrentRow(db, "users", { firestore_id: "missing" }, ""), /不存在/);
  assert.throws(() => requireCurrentRow(db, "users", { firestore_id: "101" }, "old"), /变化/);
  assert.throws(
    () => browseTable(db, 'users"; DROP TABLE users;--', new URLSearchParams()),
    /不存在/,
  );
  assert.ok(describeTables(db).some((table) => table.name === "runtime_events" && !table.writable));
  assert.ok(describeTables(db).some((table) => table.name === "users" && table.writable));
  const filtered = browseTable(
    db,
    "users",
    new URLSearchParams({ field: "uid", search: "101", page: "NaN" }),
  );
  assert.equal(filtered.total, 1);
  assert.equal(filtered.page, 1);
});
test("business filters use exact identities and combine with text search", async () => {
  for (const uid of ["701", "7010"]) {
    await mutateBusiness(
      command("users", { uid, nickname: "同名猫", timezone: "Asia/Shanghai" }),
      "1",
    );
    await mutateBusiness(
      command("user_memory_records", {
        uid,
        content: `记忆 ${uid}`,
        kind: "background",
        importance: 2,
        confidence: "fact",
      }),
      "1",
    );
  }
  const db = getDatabase();
  const memories = browseTable(
    db,
    "user_memory_records",
    new URLSearchParams({
      uid: "701",
      search: "记忆",
      status: "active",
    }),
  );
  assert.equal(memories.total, 1);
  assert.equal((memories.rows[0]!.data as Record<string, unknown>).subject_uid, "701");
  assert.equal(browseTable(db, "users", new URLSearchParams({ uid: "701" })).total, 1);
  assert.equal(browseTable(db, "users", new URLSearchParams({ uid: "' OR 1=1 --" })).total, 0);
  db.prepare("INSERT INTO knowledge_records VALUES (?,?,?,?,?,?,?,?)").run(
    "k1",
    "event",
    "active",
    1,
    1,
    null,
    "{}",
    "匹配关键词",
  );
  db.prepare("INSERT INTO knowledge_records VALUES (?,?,?,?,?,?,?,?)").run(
    "k10",
    "concept",
    "retracted",
    1,
    1,
    null,
    "{}",
    "匹配关键词",
  );
  db.prepare("INSERT INTO knowledge_revisions VALUES (?,?,?,?)").run("k1", 1, 1, "{}");
  db.prepare("INSERT INTO knowledge_revisions VALUES (?,?,?,?)").run("k10", 1, 1, "{}");
  assert.equal(
    browseTable(
      db,
      "knowledge_records",
      new URLSearchParams({
        kind: "event",
        status: "active",
        search: "匹配",
      }),
    ).total,
    1,
  );
  assert.equal(
    browseTable(
      db,
      "knowledge_records",
      new URLSearchParams({
        kind: "event",
        status: "retracted",
      }),
    ).total,
    0,
  );
  const revisions = browseTable(db, "knowledge_revisions", new URLSearchParams({ recordId: "k1" }));
  assert.equal(revisions.total, 1);
  assert.equal((revisions.rows[0]!.data as Record<string, unknown>).record_id, "k1");
  db.prepare("UPDATE knowledge_records SET document_json=? WHERE id=?").run(
    JSON.stringify({ lifecycle: "completed", validity: "valid" }),
    "k1",
  );
  for (const [filters, total] of [
    [{ kind: "event", lifecycle: "completed", validity: "valid" }, 1],
    [{ kind: "event", lifecycle: "ongoing" }, 0],
    [{ kind: "event", validity: "retracted" }, 0],
    [{ lifecycle: "' OR 1=1 --" }, 0],
  ] as const) {
    assert.equal(browseTable(db, "knowledge_records", new URLSearchParams(filters)).total, total);
  }
});
const command = (
  table: string,
  data: object,
  action = "create",
  row?: Record<string, unknown>,
) => ({
  table,
  data,
  action,
  confirm: "确认",
  revision: row ? revision(row) : "",
  key: row
    ? {
        [table === "users" || table === "diary" || table === "diary_observations"
          ? "firestore_id"
          : "id"]: row.firestore_id ?? row.id,
      }
    : {},
});
test("business CRUD preserves cache invalidation, revisions, internal table guards and confirmations", async () => {
  await mutateBusiness(
    command("users", { uid: "501", nickname: "小猫", timezone: "Asia/Shanghai" }),
    "1",
  );
  const db = getDatabase();
  let row = db.prepare("SELECT * FROM users WHERE uid='501'").get() as Record<string, unknown>;
  await mutateBusiness(
    command("users", { uid: "501", nickname: "新猫", timezone: "Asia/Tokyo" }, "update", row),
    "1",
  );
  assert.equal((await getOrCreateUser("501")).nickname, "新猫");
  await assert.rejects(
    mutateBusiness(
      command("users", { uid: "501", nickname: "旧猫", timezone: "Asia/Tokyo" }, "update", row),
      "1",
    ),
    /变化/,
  );
  await assert.rejects(
    mutateBusiness(command("users", { uid: "501", nickname: "dup", timezone: "Asia/Tokyo" }), "1"),
    /存在/,
  );
  await assert.rejects(mutateBusiness({ ...command("users", {}), confirm: "no" }, "1"));
  await assert.rejects(mutateBusiness(command("runtime_events", {}), "1"));
  await mutateBusiness(
    command("user_memory_records", {
      uid: "501",
      content: "喜欢喝茶",
      kind: "preference",
      importance: 3,
      confidence: "fact",
    }),
    "1",
  );
  let memory = browseTable(db, "user_memory_records", new URLSearchParams()).rows[0]!
    .data as Record<string, unknown>;
  assert.equal(memory.importance, 3);
  assert.equal(typeof memory.recorded_at, "number");
  assert.equal(memory.occurred_at, null);
  await mutateBusiness(
    command(
      "user_memory_records",
      {
        uid: memory.subject_uid,
        content: "喜欢喝红茶",
        kind: memory.kind,
        importance: memory.importance,
        confidence: memory.confidence,
      },
      "update",
      memory,
    ),
    "1",
  );
  assert.equal(
    db.prepare("SELECT status FROM user_memory_records WHERE id=?").pluck().get(memory.id),
    "superseded",
  );
  memory = db
    .prepare("SELECT * FROM user_memory_records WHERE subject_uid='501' AND status='active'")
    .get() as Record<string, unknown>;
  await mutateBusiness(command("user_memory_records", {}, "delete", memory), "1");
  row = db.prepare("SELECT * FROM users WHERE uid='501'").get() as Record<string, unknown>;
  await mutateBusiness(command("users", {}, "delete", row), "1");
  assert.equal(db.prepare("SELECT count(*) FROM users WHERE uid='501'").pluck().get(), 0);
});
test("diary edits never republish and delivered diaries cannot lose their ledger", async () => {
  await mutateBusiness(command("diary", { date: "2026-12-01", content: "猫的日记" }), "1");
  const db = getDatabase();
  let row = db.prepare("SELECT * FROM diary WHERE date='2026-12-01'").get() as Record<
    string,
    unknown
  >;
  await mutateBusiness(
    command("diary", { date: "2026-12-01", content: "修订日记" }, "update", row),
    "1",
  );
  await markDiaryNotificationSent("2026-12-01");
  row = db.prepare("SELECT * FROM diary WHERE date='2026-12-01'").get() as Record<string, unknown>;
  await assert.rejects(mutateBusiness(command("diary", {}, "delete", row), "1"), /已发布/);
  await mutateBusiness(command("diary", { date: "2026-12-02", content: "未发布日记" }), "1");
  const other = db.prepare("SELECT * FROM diary WHERE date='2026-12-02'").get() as Record<
    string,
    unknown
  >;
  await mutateBusiness(command("diary", {}, "delete", other), "1");
  await assert.rejects(mutateBusiness(command("diary", { date: "2026-02-31", content: "x" }), "1"));
});
test("observation and rule CRUD follows revision/retraction semantics", async () => {
  await mutateBusiness(
    command("diary_observations", { event: "今天一起喝茶", confidence: "fact", salience: 3 }),
    "1",
  );
  const db = getDatabase();
  let row = db.prepare("SELECT * FROM diary_observations WHERE status='active'").get() as Record<
    string,
    unknown
  >;
  await mutateBusiness(
    command(
      "diary_observations",
      { event: "今天一起喝红茶", confidence: "fact", salience: 3 },
      "update",
      row,
    ),
    "1",
  );
  row = db.prepare("SELECT * FROM diary_observations WHERE status='active'").get() as Record<
    string,
    unknown
  >;
  await mutateBusiness(command("diary_observations", {}, "delete", row), "1");
  await mutateBusiness(
    command("bot_rules", { content: "回答简短", reason: "后台确认", category: "general" }),
    "1",
  );
  row = db.prepare("SELECT * FROM bot_rules WHERE status='active'").get() as Record<
    string,
    unknown
  >;
  await mutateBusiness(
    command(
      "bot_rules",
      { content: "回答尽量简短", reason: "修订", category: "general" },
      "update",
      row,
    ),
    "1",
  );
  row = db.prepare("SELECT * FROM bot_rules WHERE status='active'").get() as Record<
    string,
    unknown
  >;
  await mutateBusiness(command("bot_rules", {}, "delete", row), "1");
  assert.equal(db.prepare("SELECT count(*) FROM bot_rules WHERE status='active'").pluck().get(), 0);
});
test("admin log stream excludes payloads and redacts URLs and credentials", () => {
  const stream = adminLogStream();
  stream.write("invalid");
  for (let i = 0; i < 310; i++)
    stream.write(
      JSON.stringify({
        level: 40,
        time: i,
        msg: "error https://secret.example token=abc 123456:ABC-secret",
        err: { message: "private payload" },
      }),
    );
  const logs = getAdminLogs();
  assert.equal(logs.length, 100);
  assert.ok(!JSON.stringify(logs).includes("private payload"));
  assert.ok(!JSON.stringify(logs).includes("secret.example"));
  assert.ok(!JSON.stringify(logs).includes("token=abc"));
  assert.equal(getAdminLogs(logs.at(-1)!.seq).length, 0);
});

test("voice diagnostics expose only known reasons and stages", () => {
  const stream = adminLogStream();
  const write = (msg: string, data: object) => {
    stream.write(JSON.stringify({ msg, level: 30, time: 123, text: "PRIVATE", ...data }));
    return getAdminLogs().at(-1)?.details;
  };
  assert.deepEqual(write("voice: skipped", { reason: "busy", requested: true }), {
    reason: "busy",
    requested: true,
  });
  assert.equal(write("voice: skipped", { reason: "PRIVATE", requested: true }), undefined);
  assert.deepEqual(write("voice: failed", { stage: "delivery" }), { stage: "delivery" });
});

test("admin logs expose only bounded and redacted compaction diagnostics", (t) => {
  const previous = process.env.TEST_API_KEY;
  process.env.TEST_API_KEY = "sensitive-provider-key";
  t.after(() => {
    if (previous === undefined) delete process.env.TEST_API_KEY;
    else process.env.TEST_API_KEY = previous;
  });
  const stream = adminLogStream();
  const diagnostic = {
    time: 123,
    level: 40,
    msg: "compaction knowledge update rejected by validation or budget",
    oldCursorTs: 10,
    newCursorTs: 20,
    attempted: 2,
    accepted: 1,
    privatePayload: "PRIVATE_PAYLOAD",
    err: { stack: "PRIVATE_STACK" },
    rejected: [
      {
        draftIndex: 1,
        kind: "event",
        title: "事件 sensitive-provider-key",
        id: null,
        version: null,
        evidenceEventIds: ["event-1"],
        reason: "主体或参与者缺少直接来源",
        evidence: [{ quote: "PRIVATE_QUOTE" }],
      },
    ],
  };
  stream.write(JSON.stringify(diagnostic));
  const line = getAdminLogs().at(-1)!;
  assert.deepEqual(line.details, {
    oldCursorTs: 10,
    newCursorTs: 20,
    attempted: 2,
    accepted: 1,
    rejected: [
      {
        draftIndex: 1,
        kind: "event",
        title: "事件 [REDACTED]",
        id: null,
        version: null,
        evidenceEventIds: ["event-1"],
        reason: "主体或参与者缺少直接来源",
      },
    ],
  });
  assert.doesNotMatch(JSON.stringify(line), /PRIVATE_|sensitive-provider-key/);
  stream.write(JSON.stringify({ ...diagnostic, msg: "other log" }));
  assert.equal(getAdminLogs().at(-1)!.details, undefined);
  stream.write(JSON.stringify({ ...diagnostic, rejected: Array(7).fill(diagnostic.rejected[0]) }));
  assert.equal(getAdminLogs().at(-1)!.details, undefined);
  stream.write(
    JSON.stringify({
      ...diagnostic,
      msg: "compaction retirement rejected; summary and cursor preserved",
      rejected: undefined,
      reason: "stale_or_invalid_retirement",
      validationReason: "来源消息已编辑，请使用最新版本",
      evidenceEventIds: ["event-1"],
    }),
  );
  const details = getAdminLogs().at(-1)!.details;
  assert.ok(details && "validationReason" in details);
  assert.equal(details.validationReason, "来源消息已编辑，请使用最新版本");
});

test("knowledge CRUD keeps verified evidence, revision history and index versioning", async () => {
  const db = getDatabase();
  const timestamp = knowledgeSnapshot().sourceFloorTs + 1;
  const source = {
    uid: "123",
    ts: timestamp,
    sourceText: "猫茶是大家一起喝的红茶",
    sourceEligible: true,
    messageId: 3,
  };
  db.prepare("INSERT INTO runtime_events VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(
    "admin-evidence",
    "-1",
    3,
    3,
    "message",
    "123",
    "茶猫",
    null,
    source.sourceText,
    "[]",
    "[]",
    null,
    timestamp,
    null,
    JSON.stringify(source),
  );
  const draft = {
    id: null,
    version: null,
    kind: "concept",
    title: "猫茶",
    summary: "大家一起喝的红茶",
    keywords: ["猫茶"],
    confidence: "fact",
    evidence: [{ eventId: "admin-evidence", quote: source.sourceText }],
    scope: "群内聊天",
    aliases: [],
    status: "active",
  } as const;
  // Use a mutable JSON copy, matching the browser payload.
  await mutateBusiness(command("knowledge_records", JSON.parse(JSON.stringify(draft))), "1");
  let row = db.prepare("SELECT * FROM knowledge_records").get() as Record<string, unknown>;
  await mutateBusiness(
    command(
      "knowledge_records",
      {
        ...draft,
        id: row.id,
        version: row.version,
        summary: "群友一起喝的红茶",
      },
      "update",
      row,
    ),
    "1",
  );
  row = db.prepare("SELECT * FROM knowledge_records").get() as Record<string, unknown>;
  assert.equal(row.version, 2);
  await mutateBusiness(command("knowledge_records", {}, "delete", row), "1");
  assert.equal(db.prepare("SELECT status FROM knowledge_records").pluck().get(), "retracted");
  assert.equal(db.prepare("SELECT count(*) FROM knowledge_revisions").pluck().get(), 3);
  await assert.rejects(mutateBusiness(command("users", {}), "2"), /管理员/);
});
