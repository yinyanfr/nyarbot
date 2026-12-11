import { DatabaseSync } from "node:sqlite";

function text(value, name, max = 80) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(`${name} 必须是有界非空文本`);
  }
  return value;
}

// 路径由应用传入；演示命令只创建自己的临时数据库，不读取生产配置。
export function openMemory(path = ":memory:") {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS course_sources (
      owner TEXT NOT NULL, id TEXT NOT NULL, text TEXT NOT NULL,
      PRIMARY KEY (owner, id)
    ) STRICT;
    CREATE TABLE IF NOT EXISTS course_facts (
      owner TEXT NOT NULL, id TEXT NOT NULL, topic TEXT NOT NULL,
      value TEXT NOT NULL, source_id TEXT NOT NULL, quote TEXT NOT NULL,
      revision INTEGER NOT NULL CHECK (revision > 0),
      PRIMARY KEY (owner, id), UNIQUE (owner, topic),
      FOREIGN KEY (owner, source_id) REFERENCES course_sources(owner, id) ON DELETE CASCADE
    ) STRICT;
  `);
  const columns = "owner, id, topic, value, source_id AS sourceId, quote, revision";
  const transaction = (work) => {
    db.exec("BEGIN IMMEDIATE");
    try {
      const result = work();
      db.exec("COMMIT");
      return result;
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  };
  return {
    close() {
      db.close();
    },
    // 只能由应用用已认证身份创建作用域；不注册为可由模型选择身份的工具。
    forOwner(owner) {
      text(owner, "身份");
      const get = (id) =>
        db
          .prepare(`SELECT ${columns} FROM course_facts WHERE owner = ? AND id = ?`)
          .get(owner, text(id, "记忆 ID"));
      const checkEvidence = (input) => {
        text(input.topic, "主题");
        text(input.value, "事实", 500);
        text(input.sourceId, "来源 ID");
        text(input.quote, "引文", 1_000);
        const source = db
          .prepare("SELECT text FROM course_sources WHERE owner = ? AND id = ?")
          .get(owner, input.sourceId);
        if (!source || !source.text.includes(input.quote) || !input.quote.includes(input.value)) {
          throw new Error("事实与引文必须来自当前身份的来源；包含检查不等于语义核验");
        }
      };
      return {
        addSource({ id, text: content }) {
          text(id, "来源 ID");
          text(content, "来源正文", 2_000);
          transaction(() => {
            const { count } = db
              .prepare("SELECT count(*) AS count FROM course_sources WHERE owner = ?")
              .get(owner);
            if (count >= 50) throw new Error("来源预算已耗尽");
            db.prepare("INSERT INTO course_sources(owner, id, text) VALUES (?, ?, ?)").run(
              owner,
              id,
              content,
            );
          });
        },
        remember(input) {
          text(input.id, "记忆 ID");
          return transaction(() => {
            checkEvidence(input);
            const { count } = db
              .prepare("SELECT count(*) AS count FROM course_facts WHERE owner = ?")
              .get(owner);
            if (count >= 30) throw new Error("记忆预算已耗尽");
            db.prepare(
              `INSERT INTO course_facts(owner, id, topic, value, source_id, quote, revision)
              VALUES (?, ?, ?, ?, ?, ?, 1)`,
            ).run(owner, input.id, input.topic, input.value, input.sourceId, input.quote);
            return get(input.id);
          });
        },
        revise(input) {
          text(input.id, "记忆 ID");
          if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) {
            throw new Error("需要有效预期修订号");
          }
          return transaction(() => {
            checkEvidence(input);
            const result = db
              .prepare(
                `UPDATE course_facts SET topic = ?, value = ?, source_id = ?,
              quote = ?, revision = revision + 1 WHERE owner = ? AND id = ? AND revision = ?`,
              )
              .run(
                input.topic,
                input.value,
                input.sourceId,
                input.quote,
                owner,
                input.id,
                input.expectedRevision,
              );
            if (result.changes !== 1) throw new Error("记录不存在或修订冲突");
            return get(input.id);
          });
        },
        forget(id) {
          // 仅删除事实；原始来源另由 removeSource 删除，不宣称完成所有隐私擦除。
          return (
            db
              .prepare("DELETE FROM course_facts WHERE owner = ? AND id = ?")
              .run(owner, text(id, "记忆 ID")).changes === 1
          );
        },
        removeSource(id) {
          return (
            db
              .prepare("DELETE FROM course_sources WHERE owner = ? AND id = ?")
              .run(owner, text(id, "来源 ID")).changes === 1
          );
        },
        list() {
          return db
            .prepare(`SELECT ${columns} FROM course_facts WHERE owner = ? ORDER BY id`)
            .all(owner);
        },
        search(query) {
          text(query, "关键词", 200);
          // 使用字面子串，不把 %、_ 当通配符；不是中文分词或全文索引。
          return db
            .prepare(
              `SELECT ${columns} FROM course_facts
            WHERE owner = ? AND instr(topic || ' ' || value, ?) > 0 ORDER BY id`,
            )
            .all(owner, query);
        },
      };
    },
  };
}
