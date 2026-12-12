import type { SqliteDatabase } from "../services/database.js";
import { AdminError, revision } from "./security.js";

const writable = new Set([
  "users",
  "user_memory_records",
  "diary",
  "diary_observations",
  "knowledge_records",
  "bot_rules",
]);
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;
interface Column {
  name: string;
  type: string;
  pk: number;
}

export function describeTables(db: SqliteDatabase) {
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as { name: string }[];
  return tables.map(({ name }) => ({
    name,
    writable: writable.has(name),
    count: (db.prepare(`SELECT count(*) n FROM ${quote(name)}`).get() as { n: number }).n,
    columns: db.prepare(`PRAGMA table_info(${quote(name)})`).all() as Column[],
    foreignKeys: db.prepare(`PRAGMA foreign_key_list(${quote(name)})`).all(),
  }));
}

export function tableColumns(db: SqliteDatabase, name: string): Column[] {
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=? AND name NOT LIKE 'sqlite_%'",
      )
      .get(name)
  )
    throw new AdminError(404, "表不存在");
  return db.prepare(`PRAGMA table_info(${quote(name)})`).all() as Column[];
}

export function browseTable(db: SqliteDatabase, name: string, query: URLSearchParams) {
  const columns = tableColumns(db, name);
  const page = Math.max(1, Math.min(10000, Number(query.get("page")) || 1)) | 0;
  const size = Math.max(1, Math.min(100, Number(query.get("size")) || 25)) | 0;
  const search = (query.get("search") ?? "").slice(0, 200);
  const order =
    columns.find((c) => c.name === query.get("sort"))?.name ??
    columns.find((c) => c.pk)?.name ??
    columns[0]!.name;
  const filter = columns.find((c) => c.name === query.get("field"));
  const searchable = filter ? [filter] : columns.filter((c) => /TEXT/u.test(c.type));
  const textWhere =
    search && searchable.length
      ? `(${searchable.map((c) => `CAST(${quote(c.name)} AS TEXT) LIKE ? ESCAPE '\\'`).join(" OR ")})`
      : "";
  const clauses = textWhere ? [textWhere] : [];
  const params = textWhere ? searchable.map(() => `%${search.replace(/[\\%_]/gu, "\\$&")}%`) : [];
  // Business filters are exact, independent of full-text search, and never SQL identifiers.
  const filters: Record<string, Record<string, string>> = {
    users: { uid: "uid" },
    user_memory_records: { uid: "subject_uid", status: "status" },
    knowledge_records: { kind: "kind", status: "status" },
    bot_rules: { status: "status" },
    knowledge_revisions: { recordId: "record_id" },
    knowledge_embeddings: { recordId: "record_id" },
    bot_experiences: { lifecycle: "lifecycle", validity: "validity" },
    bot_experience_updates: { recordId: "experience_id" },
    bot_experience_evidence: { recordId: "experience_id" },
    group_concepts: { status: "status" },
    knowledge_legacy_archive: { destination: "destination" },
  };
  for (const [parameter, column] of Object.entries(filters[name] ?? {})) {
    const value = query.get(parameter);
    if (value) {
      clauses.push(`${quote(column)} = ?`);
      params.push(value);
    }
  }
  if (name === "knowledge_records") {
    for (const field of ["lifecycle", "validity"]) {
      const value = query.get(field);
      if (value) {
        clauses.push(`json_extract(document_json, '$.${field}') = ?`);
        params.push(value);
      }
    }
  }
  const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
  const total = (
    db.prepare(`SELECT count(*) n FROM ${quote(name)}${where}`).get(...params) as { n: number }
  ).n;
  // Bound large JSON/text/blob cells before they cross the management socket.
  const select = columns
    .map(
      (c) =>
        `CASE typeof(${quote(c.name)}) WHEN 'blob' THEN '[binary]' WHEN 'text' THEN substr(${quote(c.name)},1,32000) ELSE ${quote(c.name)} END AS ${quote(c.name)}`,
    )
    .join(",");
  const original = db
    .prepare(
      `SELECT * FROM ${quote(name)}${where} ORDER BY ${quote(order)} ${query.get("direction") === "asc" ? "ASC" : "DESC"} LIMIT ? OFFSET ?`,
    )
    .all(...params, size, (page - 1) * size);
  const rows = db
    .prepare(
      `SELECT ${select} FROM ${quote(name)}${where} ORDER BY ${quote(order)} ${query.get("direction") === "asc" ? "ASC" : "DESC"} LIMIT ? OFFSET ?`,
    )
    .all(...params, size, (page - 1) * size);
  return {
    columns,
    total,
    page,
    size,
    writable: writable.has(name),
    rows: rows.map((row, i) => ({ data: row, revision: revision(original[i]) })),
  };
}

export function requireCurrentRow(
  db: SqliteDatabase,
  table: string,
  key: Record<string, unknown>,
  expected: string,
) {
  const columns = tableColumns(db, table).filter((c) => c.pk);
  if (
    !columns.length ||
    columns.some((c) => typeof key[c.name] !== "string" && typeof key[c.name] !== "number")
  )
    throw new AdminError(400, "主键无效");
  const row = db
    .prepare(
      `SELECT * FROM ${quote(table)} WHERE ${columns.map((c) => `${quote(c.name)}=?`).join(" AND ")}`,
    )
    .get(...columns.map((c) => key[c.name])) as Record<string, unknown> | undefined;
  if (!row) throw new AdminError(404, "记录不存在");
  if (revision(row) !== expected) throw new AdminError(409, "记录已变化，请刷新后重试");
  return row;
}
