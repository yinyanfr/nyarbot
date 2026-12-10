import type { SqliteDatabase } from "./database.js";
import { normalizeVector, type SemanticMemorySearch } from "./memory-embeddings.js";

export async function indexKnowledgeBatch(
  db: SqliteDatabase,
  search: SemanticMemorySearch,
  signal: AbortSignal,
): Promise<number> {
  const rows = db
    .prepare(
      `SELECT r.id, r.version, r.search_text FROM knowledge_records r
    LEFT JOIN knowledge_embeddings e ON e.record_id=r.id AND e.version=r.version AND e.model_key=?
    WHERE e.record_id IS NULL AND r.status != 'retracted' ORDER BY r.updated_at DESC, r.id LIMIT 8`,
    )
    .all(search.modelKey) as { id: string; version: number; search_text: string }[];
  if (!rows.length) return 0;
  const vectors = await search.embed(
    rows.map((row) => row.search_text),
    signal,
  );
  signal.throwIfAborted();
  if (vectors.length !== rows.length) throw new Error("Invalid knowledge embedding batch");
  const buffers = vectors.map((vector) => {
    const normalized = normalizeVector(vector);
    const buffer = Buffer.alloc(normalized.length * 4);
    normalized.forEach((value, i) => buffer.writeFloatLE(value, i * 4));
    return buffer;
  });
  return db.transaction(() => {
    const put = db.prepare(`INSERT INTO knowledge_embeddings
      SELECT id, version, ?, ? FROM knowledge_records WHERE id=? AND version=? AND status != 'retracted'
      ON CONFLICT(record_id) DO UPDATE SET version=excluded.version, model_key=excluded.model_key, vector=excluded.vector`);
    return rows.reduce(
      (count, row, i) => count + put.run(search.modelKey, buffers[i], row.id, row.version).changes,
      0,
    );
  })();
}
