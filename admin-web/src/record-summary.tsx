import type { ReactNode } from "react";
import { Space, Tag, Typography } from "antd";
import { stamp } from "./api";
import { documentOf, human, labels } from "./readable";
import styles from "./styles.module.css";

const summaryFields: Record<string, string[]> = {
  diary_publications: ["destination", "detail"],
};
const summaryLabels: Record<string, string> = {
  destination: "发布目的地",
  detail: "交付结果",
};
const present = (value: unknown) => value !== null && value !== undefined && value !== "";
const text = (value: unknown): string => {
  if (Array.isArray(value)) return value.map(text).join("、");
  if (value && typeof value === "object") return JSON.stringify(value);
  return String(value ?? "");
};
function time(value: unknown) {
  if (!present(value)) return "未设置";
  if (typeof value === "number") return stamp(value);
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? stamp(parsed) : String(value);
}

export function RecordSummary({
  table,
  row,
  userName,
  actions,
}: {
  table: string;
  row: Record<string, unknown>;
  userName: (uid: string) => ReactNode;
  actions: ReactNode;
}) {
  const doc = documentOf(row);
  const value = { ...row, ...doc };
  const title =
    table === "users"
      ? value.nickname
      : (value.title ?? value.name ?? value.date ?? value.local_date);
  let content = [
    "content",
    "summary",
    "definition",
    "event",
    "text",
    "generated_diary",
    "memory",
    "error",
    "reason",
  ]
    .map((key) => value[key])
    .find(present);
  if (!present(content) && typeof value.messages_json === "string") {
    try {
      const messages: unknown = JSON.parse(value.messages_json);
      if (Array.isArray(messages))
        content = messages.filter((entry) => typeof entry === "string").join("\n");
    } catch {
      /* The full record remains available in details. */
    }
  }
  // Internal tables without prose still get a compact, useful scalar summary.
  const fallback = Object.entries(value)
    .filter(([key, entry]) => !/(?:_json|vector|search_text)$/.test(key) && present(entry))
    .slice(0, 3);
  const metadata = (summaryFields[table] ?? [])
    .filter((key) => present(value[key]))
    .map((key) => [key, value[key]] as const);
  for (const key of [
    "currentState",
    "current_state",
    "scope",
    "retentionReason",
    "retention_reason",
    "setting_key",
    "operation",
    "destination",
  ]) {
    if (present(value[key]) && !metadata.some(([field]) => field === key))
      metadata.push([key, value[key]]);
  }
  const uid =
    value.subject_uid ??
    value.subjectUid ??
    value.uid ??
    value.user_id ??
    value.source_uid ??
    value.owner;
  const people = [
    ...new Set([
      ...(present(uid) ? [String(uid)] : []),
      ...(Array.isArray(value.participants) ? value.participants.map(String) : []),
    ]),
  ];
  const start = value.startedAt ?? value.occurred_at ?? value.recorded_at;
  const end = value.endedAt ?? value.ended_at ?? value.expires_at;
  const experience = value.kind === "event" || table === "bot_experiences";
  const valid = table === "user_memory_records";
  const recorded =
    value.updatedAt ??
    value.updated_at ??
    value.generated_at ??
    value.created_at ??
    value.recorded_at ??
    value.ts ??
    value.started_at ??
    value.completed_at ??
    value.published_at ??
    value.sent_at;
  return (
    <>
      <div className={styles.simpleRecordHeading}>
        <Space wrap>
          {present(title) && <Typography.Text strong>{text(title)}</Typography.Text>}
          {present(value.kind) && <Tag>{human(value.kind)}</Tag>}
          {present(value.status) && <Tag>{human(value.status)}</Tag>}
          {present(value.lifecycle) && <Tag>{human(value.lifecycle)}</Tag>}
          {present(value.validity) && <Tag>{human(value.validity)}</Tag>}
        </Space>
        <Space>{actions}</Space>
      </div>
      {present(content) ? (
        <Typography.Paragraph
          className={styles.simpleContent}
          ellipsis={{ rows: 4, expandable: true, symbol: "展开" }}
        >
          {text(content)}
        </Typography.Paragraph>
      ) : (
        !present(title) && (
          <div className={styles.simpleContent}>
            {fallback.map(([key, entry]) => (
              <div key={key}>
                {labels[key] ?? key}：{text(entry)}
              </div>
            ))}
          </div>
        )
      )}
      <div className={styles.simpleMeta}>
        {metadata.map(([key, entry]) => (
          <div key={key}>
            {summaryLabels[key] ?? labels[key] ?? key}：
            {["operation", "destination"].includes(key) ? human(entry) : text(entry)}
          </div>
        ))}
        {people.length > 0 && (
          <div>
            用户：
            {people.map((id) => (
              <span key={id}>{userName(id)} </span>
            ))}
          </div>
        )}
        {!people.length && present(value.subject_name ?? value.display_name ?? value.name) && (
          <div>用户：{text(value.subject_name ?? value.display_name ?? value.name)}</div>
        )}
        {experience ? (
          <div>
            经历时间：{time(value.startedAt ?? value.started_at)} →{" "}
            {present(end) ? time(end) : "结束时间未记录"}
            {value.lifecycle === "completed" && "（已完成，仍保留历史）"}
          </div>
        ) : valid ? (
          <div>
            有效时间：{time(start)} →{" "}
            {present(end)
              ? time(end)
              : value.status && value.status !== "active"
                ? "已失效（结束时间未记录）"
                : "未设截止时间"}
          </div>
        ) : (
          present(recorded) && <div>时间：{time(recorded)}</div>
        )}
        {table === "users" && present(value.timezone) && <div>时区：{text(value.timezone)}</div>}
      </div>
    </>
  );
}
