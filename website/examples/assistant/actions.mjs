import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";

function bounded(value, max = 80) {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new Error("文本无效或超量");
  return value;
}

// 独立教学数据库；认证、真实审批 UI 和外部交付由调用方负责。
export function openActions(path = ":memory:", { clock = Date.now, authorize = () => false } = {}) {
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE IF NOT EXISTS course_actions (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, target TEXT NOT NULL, text TEXT NOT NULL,
    digest TEXT NOT NULL, expires_at INTEGER NOT NULL,
    state TEXT NOT NULL CHECK(state IN ('pending','approved','running','succeeded','unknown','rejected')),
    receipt_id TEXT
  ) STRICT`);
  const time = () => {
    const value = clock();
    if (!Number.isSafeInteger(value) || value < 0) throw new Error("时钟无效");
    return value;
  };
  return {
    close() {
      db.close();
    },
    // 作用域、审批和核对接口只能由应用认证层使用，不能注册给模型。
    forOwner(owner) {
      bounded(owner);
      const get = (id) => {
        const row = db
          .prepare(
            `SELECT id, owner, target, text, digest, expires_at AS expiresAt,
          state, receipt_id AS receiptId FROM course_actions WHERE owner = ? AND id = ?`,
          )
          .get(owner, bounded(id));
        if (!row) throw new Error("动作不存在或不可访问");
        return row;
      };
      return {
        get,
        propose(input, ttlMs = 60_000) {
          if (
            !input ||
            Object.keys(input).sort().join(",") !== "target,text" ||
            input.target !== "draft-board"
          )
            throw new Error("只允许固定目标的发布提案");
          bounded(input.text, 500);
          if (!Number.isSafeInteger(ttlMs) || ttlMs < 1 || ttlMs > 60_000)
            throw new Error("审批期限无效");
          const expiresAt = time() + ttlMs;
          if (!Number.isSafeInteger(expiresAt)) throw new Error("审批期限溢出");
          const id = randomUUID();
          const digest = createHash("sha256")
            .update(
              JSON.stringify({
                operation: "publish_note",
                owner,
                target: input.target,
                text: input.text,
              }),
            )
            .digest("hex");
          const inserted = db
            .prepare(
              `INSERT INTO course_actions
            (id, owner, target, text, digest, expires_at, state)
            SELECT ?, ?, ?, ?, ?, ?, 'pending'
            WHERE (SELECT count(*) FROM course_actions) < 100`,
            )
            .run(id, owner, input.target, input.text, digest, expiresAt);
          if (inserted.changes !== 1) throw new Error("教学动作预算已耗尽");
          return get(id);
        },
        approve(id, expectedDigest) {
          bounded(expectedDigest);
          const result = db
            .prepare(
              `UPDATE course_actions SET state = 'approved'
            WHERE owner = ? AND id = ? AND digest = ? AND state = 'pending' AND expires_at > ?`,
            )
            .run(owner, bounded(id), expectedDigest, time());
          if (result.changes !== 1) throw new Error("审批失效、内容不符或状态冲突");
          return get(id);
        },
        reject(id) {
          const result = db
            .prepare(
              `UPDATE course_actions SET state = 'rejected'
            WHERE owner = ? AND id = ? AND state IN ('pending','approved')`,
            )
            .run(owner, bounded(id));
          if (result.changes !== 1) throw new Error("不能撤销已开始的动作");
          return get(id);
        },
        claim(id) {
          const action = get(id);
          if (authorize({ owner, target: action.target }) !== true)
            throw new Error("当前权限不允许执行");
          const result = db
            .prepare(
              `UPDATE course_actions SET state = 'running'
            WHERE owner = ? AND id = ? AND state = 'approved' AND expires_at > ?`,
            )
            .run(owner, id, time());
          if (result.changes !== 1) throw new Error("动作未获准、过期或已被领取；不能自动重发");
          return get(id);
        },
        markUnknown(id) {
          db.prepare(
            `UPDATE course_actions SET state = 'unknown'
            WHERE owner = ? AND id = ? AND state = 'running'`,
          ).run(owner, bounded(id));
          return get(id);
        },
        // 只有发送回执或受信任人工核对才能调用；不是“模型说成功”的入口。
        confirmDelivered(id, receiptId) {
          bounded(receiptId);
          const result = db
            .prepare(
              `UPDATE course_actions SET state = 'succeeded', receipt_id = ?
            WHERE owner = ? AND id = ? AND state IN ('running','unknown')`,
            )
            .run(receiptId, owner, bounded(id));
          if (result.changes !== 1) throw new Error("交付确认状态冲突");
          return get(id);
        },
      };
    },
  };
}

export async function dispatchAction(scope, id, send) {
  const action = scope.claim(id); // 持久领取在 await 外部副作用之前完成。
  try {
    const receipt = await send({ actionId: action.id, target: action.target, text: action.text });
    return scope.confirmDelivered(id, receipt?.id);
  } catch {
    return scope.markUnknown(id); // 保守停止，不自动重发。重开后 running 同样不能重发。
  }
}
