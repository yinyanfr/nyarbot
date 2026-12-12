import type { ReactNode } from "react";
import { Alert, Descriptions, Space, Table, Tag, Typography } from "antd";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { api, stamp } from "./api";
import { DataDisplay } from "./data-display";

export const labels: Record<string, string> = {
  uid: "Telegram ID",
  nickname: "昵称",
  timezone: "时区",
  firestore_id: "记录 ID",
  id: "条目 ID",
  subject_uid: "所属用户",
  content: "内容",
  kind: "类型",
  occurred_at: "发生时间",
  recorded_at: "记录时间",
  importance: "重要程度",
  confidence: "可信度",
  exact_quote: "原话",
  reflection: "反思",
  tags_json: "标签",
  source_refs_json: "来源",
  expires_at: "过期时间",
  status: "状态",
  supersedes_id: "替代条目",
  origin: "来源类型",
  legacy_position: "旧版顺序",
  title: "标题",
  summary: "摘要",
  background: "背景",
  keywords: "关键词",
  category: "分类",
  subjectUid: "主体用户",
  participants: "参与者",
  startedAt: "开始时间",
  endedAt: "结束时间",
  scope: "适用语境",
  aliases: "别名",
  resolution: "结论",
  progress: "进展",
  evidence: "直接消息证据",
  createdAt: "创建时间",
  updatedAt: "更新时间",
  recordedAt: "记录时间",
  eventId: "来源事件 ID",
  quote: "原话",
  ts: "时间",
  messageId: "消息 ID",
  text: "内容",
  version: "版本",
  updated_at: "更新时间",
  ended_at: "结束时间",
  record_id: "知识 ID",
  model_key: "索引模型",
  chatId: "群 ID",
  chat_id: "群 ID",
  message_id: "消息 ID",
  source: "来源",
  nighty_timestamp: "上次晚安时间",
  last_morning_greet: "上次早安时间",
  paused: "主动发言已暂停",
  indexed: "本批已索引条目数",
  reset: "上下文已清空",
  result: "执行结果",
  database: "数据库检查",
  runtime: "会话运行状态",
  proactive: "主动检查器",
  voiceConfigured: "语音服务已配置",
  memorySearchMode: "记忆检索模式",
  oldCursorTs: "压缩范围起点（不含）",
  newCursorTs: "压缩范围终点",
  attempted: "尝试更新条数",
  accepted: "接受条数",
  rejected: "被拒绝条目",
  draftIndex: "批内序号",
  evidenceEventIds: "证据事件 ID",
  reason: "原因",
  validationReason: "具体校验原因",
  knowledgeUpdates: "知识更新诊断",
  lifecycle: "生命周期",
  validity: "有效性",
  currentState: "当前状态",
  current_state: "当前状态",
  continuityNotes: "连续性说明",
  continuity_notes: "连续性说明",
  retentionReason: "保留理由",
  retention_reason: "保留理由",
  domain: "经历语境",
  owner: "归属",
  setting_key: "设定槽位",
  operation: "补丁方式",
  destination: "迁移去向",
  target_id: "目标条目",
  manifest_sha256: "清单摘要",
  migrated_at: "迁移时间",
  revisions_json: "迁移前修订",
  experience_id: "经历 ID",
  update_id: "阶段 ID",
  runtime_event_id: "原始消息事件 ID",
  actor_uid: "来源用户",
  message_timestamp: "消息时间",
  relation: "证据关系",
  resulting_state: "阶段结果",
  supersedes_update_id: "更正的阶段",
  started_at: "开始时间",
  created_at: "创建时间",
  participants_json: "参与者",
  aliases_json: "别名",
  keywords_json: "关键词",
};
const values: Record<string, string> = {
  active: "有效 / 进行中",
  superseded: "已替代 / 撤销",
  retracted: "已撤销",
  resolved: "已解决",
  ended: "已结束",
  cancelled: "已取消",
  fact: "事实",
  claim: "当事人陈述",
  inference: "推测",
  uncertain: "不确定",
  event: "事件",
  concept: "概念",
  roleplay: "角色扮演",
  real_world: "现实事件",
  background: "背景",
  preference: "偏好",
  relationship: "关系",
  reflection: "反思",
  conversation: "对话",
  legacy: "旧版迁移",
  ongoing: "进行中",
  completed: "已完成（保留历史）",
  valid: "有效",
  disputed: "有争议",
  shared_story: "共同故事",
  pending: "待审批",
  rejected: "已拒绝",
  override: "覆盖",
  supplement: "补充",
  experience: "自身经历",
  user_memory: "用户记忆",
  setting_review: "设定待审核（未生效）",
  diary_archive: "观察归档（不补发）",
};
export const human = (value: unknown) => values[String(value)] ?? String(value ?? "未设置");
export function documentOf(row: Record<string, unknown>): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(String(row.document_json));
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}
export function ReadableValue({
  value,
  field = "",
  userName,
}: {
  value: unknown;
  field?: string;
  userName?: (uid: string) => ReactNode;
}) {
  if (value === null || value === undefined || value === "")
    return <Typography.Text type="secondary">未设置</Typography.Text>;
  if (field.endsWith("_json") && typeof value === "string") {
    try {
      return <ReadableValue value={JSON.parse(value)} userName={userName} />;
    } catch {
      return <Alert type="warning" title="数据格式异常，无法展示" />;
    }
  }
  if (Array.isArray(value)) {
    if (!value.length) return <Typography.Text type="secondary">暂无</Typography.Text>;
    return (
      <Space orientation="vertical">
        {value.map((item, index) => (
          <div key={index}>
            <ReadableValue
              value={item}
              field={field === "participants" ? "uid" : ""}
              userName={userName}
            />
          </div>
        ))}
      </Space>
    );
  }
  if (typeof value === "object")
    return <ReadableFields value={value as Record<string, unknown>} userName={userName} />;
  if (["uid", "subject_uid", "subjectUid", "actor_uid", "owner"].includes(field) && userName)
    return <>{userName(String(value))}</>;
  if (
    /(?:_at|At)$/u.test(field) ||
    field === "message_timestamp" ||
    ["ts", "oldCursorTs", "newCursorTs", "nighty_timestamp", "last_morning_greet"].includes(field)
  )
    return <>{stamp(value)}</>;
  return (
    <span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
      {typeof value === "boolean"
        ? value
          ? "是"
          : "否"
        : [
              "kind",
              "confidence",
              "status",
              "origin",
              "category",
              "domain",
              "lifecycle",
              "validity",
              "operation",
              "destination",
            ].includes(field)
          ? human(value)
          : String(value)}
    </span>
  );
}
export function ReadableFields({
  value,
  userName,
}: {
  value: Record<string, unknown>;
  userName?: (uid: string) => ReactNode;
}) {
  return (
    <Descriptions
      column={1}
      bordered
      size="small"
      items={Object.entries(value).map(([key, entry]) => ({
        key,
        label: labels[key] ?? key,
        children: <ReadableValue value={entry} field={key} userName={userName} />,
      }))}
    />
  );
}

export function KnowledgeRelated({
  id,
  version,
  kind,
  userName,
}: {
  id: string;
  version: unknown;
  kind?: unknown;
  userName: (uid: string) => ReactNode;
}) {
  const revisions = useQuery({
    queryKey: ["rows", "knowledge-revisions", id],
    queryFn: () =>
      api<{ rows: { data: Record<string, unknown>; revision: string }[] }>(
        `admin/browse?table=knowledge_revisions&recordId=${encodeURIComponent(id)}&sort=version&direction=desc&size=100`,
      ),
  });
  const index = useQuery({
    queryKey: ["rows", "knowledge-index", id],
    queryFn: () =>
      api<{ rows: { data: Record<string, unknown> }[] }>(
        `admin/browse?table=knowledge_embeddings&recordId=${encodeURIComponent(id)}`,
      ),
  });
  const embedding = index.data?.rows[0]?.data;
  return (
    <Space orientation="vertical" style={{ width: "100%", marginTop: 20 }}>
      <Typography.Title level={5}>结构化记录与来源（只读）</Typography.Title>
      <Space wrap>
        {(kind === "event"
          ? [
              ["bot_experiences", "id", "经历状态"],
              ["bot_experience_updates", "experience_id", "关键阶段"],
              ["bot_experience_evidence", "experience_id", "来源快照"],
            ]
          : [["group_concepts", "id", "概念定义"]]
        ).map(([table, field, label]) => (
          <Link
            key={table}
            to={`/database?${new URLSearchParams({ table: table!, field: field!, search: id })}`}
          >
            {label}
          </Link>
        ))}
      </Space>
      <Typography.Title level={5}>检索索引</Typography.Title>
      {index.isError ? (
        <Alert type="error" title={index.error.message} />
      ) : (
        <>
          <Tag>
            {index.isPending
              ? "加载中"
              : !embedding
                ? "尚未建立索引"
                : embedding.version === version
                  ? "索引版本一致"
                  : "索引待更新"}
          </Tag>
          {embedding && (
            <ReadableFields
              value={{ version: embedding.version, model_key: embedding.model_key }}
            />
          )}
        </>
      )}
      <Typography.Title level={5}>修订记录</Typography.Title>
      {revisions.isError && <Alert type="error" title={revisions.error.message} />}
      <DataDisplay
        rows={revisions.data?.rows ?? []}
        rowKey={(row) => row.revision}
        loading={revisions.isPending}
        renderItem={(row) => (
          <>
            <Space wrap>
              <Tag>版本 {String(row.data.version)}</Tag>
              <Typography.Text type="secondary">{stamp(row.data.recorded_at)}</Typography.Text>
            </Space>
            <details>
              <summary>查看修订内容</summary>
              {documentOf(row.data) ? (
                <ReadableFields value={documentOf(row.data)!} userName={userName} />
              ) : (
                <Alert type="warning" title="修订数据格式异常" />
              )}
            </details>
          </>
        )}
      >
        <Table<{ data: Record<string, unknown>; revision: string }>
          rowKey="revision"
          size="small"
          loading={revisions.isPending}
          dataSource={revisions.data?.rows ?? []}
          pagination={false}
          columns={[
            { title: "版本", dataIndex: ["data", "version"] },
            { title: "记录时间", dataIndex: ["data", "recorded_at"], render: stamp },
          ]}
          expandable={{
            expandedRowRender: (row) => {
              const value = documentOf(row.data);
              return value ? (
                <ReadableFields value={value} userName={userName} />
              ) : (
                <Alert type="warning" title="修订数据格式异常" />
              );
            },
          }}
        />
      </DataDisplay>
    </Space>
  );
}
