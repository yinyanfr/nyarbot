import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router";
import {
  Alert,
  App,
  Button,
  Card,
  Descriptions,
  Drawer,
  Input,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import { EditOutlined, EyeOutlined, PlusOutlined, ReloadOutlined } from "@ant-design/icons";
import { api, pretty, stamp } from "./api";
import { documentOf, human, KnowledgeRelated, labels, ReadableFields } from "./readable";
import styles from "./styles.module.css";
import { DataDisplay } from "./data-display";
import { RecordSummary } from "./record-summary";

interface Column {
  name: string;
  type: string;
  pk: number;
}
interface ForeignKey {
  table: string;
  from: string;
  to: string;
}
interface TableInfo {
  name: string;
  count: number;
  writable: boolean;
  columns: Column[];
  foreignKeys: ForeignKey[];
}
interface DataRow {
  data: Record<string, unknown>;
  revision: string;
}
interface Page {
  rows: DataRow[];
  columns: Column[];
  total: number;
  writable: boolean;
}
const names: Record<string, string> = {
  users: "用户",
  user_memory_records: "用户记忆",
  diary: "日记正文",
  diary_observations: "结构化观察",
  diary_generation_records: "生成记录",
  diary_publications: "发布记录",
  knowledge_records: "记忆检索投影（编辑入口）",
  bot_experiences: "猫的经历",
  bot_experience_updates: "经历关键进展",
  bot_experience_evidence: "经历来源",
  group_concepts: "群内概念",
  knowledge_legacy_archive: "旧事件迁移档案",
  knowledge_revisions: "知识修订",
  knowledge_embeddings: "结构化记忆检索索引",
  bot_rules: "长期设定",
  runtime_events: "运行事件",
  runtime_turns: "AI 轮次",
  runtime_group: "群上下文",
  group_messages: "群消息",
};
const groups: Record<string, string[]> = {
  users: ["users"],
  memories: ["user_memory_records"],
  diary: [
    "diary",
    "diary_observations",
    "diary_generation_records",
    "diary_publications",
    "diary_notification_deliveries",
  ],
  // The business view uses projection columns and filters; internal v8 tables
  // remain available through the generic database browser.
  knowledge: ["knowledge_records"],
  experiences: ["knowledge_records"],
  concepts: ["knowledge_records"],
  archives: ["knowledge_legacy_archive"],
  rules: ["bot_rules"],
};
const tableCategories = [
  { label: "用户与个人记忆", tables: ["users", "user_memory_records", "user_memory_embeddings"] },
  { label: "授权设定", tables: ["bot_rules"] },
  {
    label: "自身经历与群内概念（结构化只读）",
    tables: [
      "bot_experiences",
      "bot_experience_updates",
      "bot_experience_evidence",
      "group_concepts",
    ],
  },
  {
    label: "检索与修订（投影非独立记忆）",
    tables: ["knowledge_records", "knowledge_revisions", "knowledge_embeddings"],
  },
  { label: "迁移审计档案（不参与召回）", tables: ["knowledge_legacy_archive"] },
  { label: "日记与观察", tables: groups.diary! },
  {
    label: "运行上下文（非长期记忆）",
    tables: [
      "runtime_events",
      "runtime_turns",
      "runtime_group",
      "runtime_compactions",
      "group_messages",
    ],
  },
];
const viewColumns: Record<string, string[]> = {
  knowledge: ["kind", "title", "summary", "status", "version", "updated_at"],
  experiences: [
    "title",
    "currentState",
    "category",
    "lifecycle",
    "validity",
    "version",
    "updated_at",
  ],
  concepts: ["title", "scope", "summary", "status", "version", "updated_at"],
  archives: ["title", "destination", "target_id", "reason", "version", "migrated_at"],
  rules: ["content", "setting_key", "operation", "category", "status", "created_at"],
};
const viewTitles: Record<string, string> = {
  users: "用户查看器",
  memories: "用户记忆",
  experiences: "猫的自身经历",
  concepts: "群内概念",
  knowledge: "记忆检索投影（兼容入口）",
  archives: "旧事件迁移档案",
  rules: "授权设定",
  diary: "日记与观察",
};
const viewDescriptions: Record<string, string> = {
  experiences:
    "只保存猫自身需要持续接续的背景。生命周期与有效性独立，完成不等于遗忘；编辑经校验后同步结构化经历与检索投影。",
  concepts: "有适用语境的群内定义，不是用户事实，也不提供设定授权。",
  rules: "管理员授权的设定补充与覆盖。经历和历史设定请求不会自动生效，安全与权限边界不可覆盖。",
  diary: "观察、生成正文与发布记录分开保存；修改档案不会自动补发。",
  archives:
    "v7 原文与修订的只读迁移审计。设定待审核不等于已批准，观察归档不补发日记；本档案不参与召回。",
};
function displayValue(row: Record<string, unknown>, name: string) {
  return row[name] ?? documentOf(row)?.[name];
}
const templates: Record<string, Record<string, unknown>> = {
  users: { uid: "", nickname: "", timezone: "Asia/Shanghai" },
  user_memory_records: {
    uid: "",
    content: "",
    kind: "background",
    importance: 2,
    confidence: "fact",
  },
  diary: {
    date: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai" }).format(new Date()),
    content: "",
  },
  diary_observations: { event: "", confidence: "fact", salience: 3 },
  bot_rules: { content: "", reason: "", category: "general" },
  knowledge_records: {
    id: null,
    version: null,
    kind: "concept",
    title: "",
    summary: "",
    keywords: [],
    confidence: "fact",
    evidence: [{ eventId: "", quote: "" }],
    scope: "",
    aliases: [],
    status: "active",
  },
};
function draftFor(table: string, row?: Record<string, unknown>) {
  if (!row) return templates[table] ?? {};
  if (table === "users")
    return { uid: row.uid, nickname: row.nickname, timezone: row.timezone ?? "Asia/Shanghai" };
  if (table === "user_memory_records")
    return {
      uid: row.subject_uid,
      content: row.content,
      kind: row.kind === "legacy" ? "background" : row.kind,
      importance: row.importance,
      confidence: row.confidence,
    };
  if (table === "diary") return { date: row.date, content: row.generated_diary ?? "" };
  if (table === "diary_observations") {
    const value = JSON.parse(String(row.source_json));
    return Object.fromEntries(
      [
        "event",
        "occurredAt",
        "subjectUid",
        "subjectName",
        "subjectUsername",
        "exactQuote",
        "immediateReaction",
        "interpretation",
        "unsaidThought",
        "unresolvedQuestion",
        "confidence",
        "salience",
        "tags",
      ]
        .filter((key) => value[key] !== undefined)
        .map((key) => [key, value[key]]),
    );
  }
  if (table === "knowledge_records") {
    const value = JSON.parse(String(row.document_json));
    const common = {
      id: value.id,
      version: value.version,
      kind: value.kind,
      title: value.title,
      summary: value.summary,
      keywords: value.keywords,
      confidence: value.confidence,
      status: value.status,
      evidence: value.evidence.slice(0, 3).map((ref: { eventId: string; quote: string }) => ({
        eventId: ref.eventId,
        quote: ref.quote,
      })),
    };
    return value.kind === "concept"
      ? { ...common, scope: value.scope, aliases: value.aliases }
      : {
          ...common,
          retentionReason: value.retentionReason,
          currentState: value.currentState ?? null,
          continuityNotes: value.continuityNotes ?? null,
          validity: value.validity ?? "valid",
          updateType: "progress",
          supersedesUpdateId: null,
          category: value.category,
          subjectUid: value.subjectUid,
          participants: value.participants,
          startedAt: value.startedAt === null ? null : new Date(value.startedAt).toISOString(),
          progress: value.progress.at(-1)?.text ?? value.summary,
          resolution: value.resolution,
        };
  }
  if (table === "bot_rules")
    return {
      content: row.content,
      reason: row.reason,
      category: row.category,
      ...(row.setting_key ? { key: row.setting_key } : {}),
      operation: row.operation ?? "supplement",
    };
  return {};
}
function cell(value: unknown) {
  if (value === null) return <Typography.Text type="secondary">NULL</Typography.Text>;
  const text = typeof value === "string" ? value : String(value);
  return (
    <span title={text.slice(0, 500)} className={styles.cell}>
      {text}
    </span>
  );
}

export function DataBrowser({ group, ownerUid }: { group?: string; ownerUid?: string }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [sort, setSort] = useState("");
  const [direction, setDirection] = useState("desc");
  const [selected, setSelected] = useState<DataRow>();
  const [editing, setEditing] = useState<{ action: string; row?: DataRow }>();
  const [editor, setEditor] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const effectiveSort = sort || (group === "memories" ? "recorded_at" : "");
  const openRelation = (query: URLSearchParams) => {
    setPage(1);
    setSearch("");
    setSearchInput("");
    setSort("");
    setDirection("desc");
    setSelected(undefined);
    navigate(`/database?${query}`);
  };
  const knowledgeView = ["knowledge", "experiences", "concepts"].includes(group ?? "");
  const business = ["users", "memories", ...Object.keys(viewColumns)].includes(group ?? "");
  const directory = useQuery({
    queryKey: ["rows", "user-directory"],
    enabled: true,
    queryFn: async () => {
      const users: Record<string, unknown>[] = [];
      for (let page = 1; page <= 10000; page++) {
        const result = await api<Page>(
          `admin/browse?table=users&size=100&page=${page}&sort=nickname&direction=asc`,
        );
        users.push(...result.rows.map((row) => row.data));
        if (users.length >= result.total || !result.rows.length) break;
      }
      return users;
    },
  });
  const userLabel = (uid: string) => {
    const user = directory.data?.find((entry) => String(entry.uid) === uid);
    return user?.nickname
      ? `${user.nickname}（${uid}）`
      : uid === "bot"
        ? "Nyar（bot）"
        : `用户 ${uid}`;
  };
  const userLink = (uid: string) => (
    <Button type="link" onClick={() => navigate(`/users?uid=${encodeURIComponent(uid)}`)}>
      {userLabel(uid)}
    </Button>
  );
  const tables = useQuery({
    queryKey: ["tables"],
    queryFn: () => api<TableInfo[]>("admin/tables"),
  });
  const available = (tables.data ?? []).filter(
    (item) => !group || groups[group]?.includes(item.name),
  );
  const table = available.find((item) => item.name === params.get("table")) ?? available[0];
  const field = ownerUid ? "" : (params.get("field") ?? "");
  const relationSearch = ownerUid ? null : params.get("search");
  const uid = ownerUid ?? params.get("uid") ?? "";
  const query = new URLSearchParams({
    table: table?.name ?? "",
    page: String(page),
    size: "25",
    search: relationSearch ?? search,
    sort: effectiveSort,
    direction,
    field,
    ...(business && uid ? { uid } : {}),
    ...(knowledgeView
      ? {
          kind:
            group === "experiences"
              ? "event"
              : group === "concepts"
                ? "concept"
                : (params.get("kind") ?? ""),
          status: params.get("status") ?? "",
          ...(group === "experiences"
            ? { lifecycle: params.get("lifecycle") ?? "", validity: params.get("validity") ?? "" }
            : {}),
        }
      : {}),
    ...(group === "archives" ? { destination: params.get("destination") ?? "" } : {}),
    ...(group === "rules" ? { status: params.get("status") ?? "" } : {}),
  });
  const data = useQuery({
    queryKey: ["rows", query.toString()],
    queryFn: () => api<Page>(`admin/browse?${query}`),
    enabled: Boolean(table),
  });
  useEffect(() => {
    if (group === "users" && uid && data.data?.rows[0]) setSelected(data.data.rows[0]);
  }, [group, uid, data.data]);
  const openEdit = (action: string, row?: DataRow) => {
    try {
      setEditor(
        pretty(
          action === "delete" || ["approve", "reject"].includes(action)
            ? {}
            : !row && table!.name === "user_memory_records" && uid
              ? { ...templates.user_memory_records, uid }
              : !row && group === "experiences"
                ? {
                    ...templates.knowledge_records,
                    kind: "event",
                    category: "roleplay",
                    subjectUid: "bot",
                    retentionReason: "",
                    currentState: null,
                    continuityNotes: null,
                    validity: "valid",
                    updateType: "established",
                    supersedesUpdateId: null,
                    participants: [],
                    startedAt: null,
                    progress: "",
                    resolution: null,
                  }
                : draftFor(table!.name, row?.data),
        ),
      );
      setEditing({ action, row });
      setConfirm("");
    } catch {
      message.error("记录结构无效或过大，请先核对原始数据");
    }
  };
  async function save() {
    if (!editing || !table) return;
    setSaving(true);
    try {
      const key = Object.fromEntries(
        table.columns.filter((c) => c.pk).map((c) => [c.name, editing.row?.data[c.name]]),
      );
      const result = await api<{ warning?: string }>("admin/mutate", {
        table: table.name,
        action: editing.action,
        key,
        revision: editing.row?.revision ?? "",
        data: JSON.parse(editor),
        confirm,
      });
      message.success(result.warning ?? "操作已完成");
      setEditing(undefined);
      setSelected(undefined);
      await queryClient.invalidateQueries({ queryKey: ["rows"] });
      await queryClient.invalidateQueries({ queryKey: ["tables"] });
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <Space orientation="vertical" size={20} className={styles.full}>
      {!ownerUid && (
        <div className={styles.pageHeading}>
          <div>
            <Typography.Text type="secondary">DATA EXPLORER</Typography.Text>
            <Typography.Title level={2}>
              {group ? viewTitles[group] : "数据库浏览器"}
            </Typography.Title>
            <Typography.Text type="secondary">
              {viewDescriptions[group ?? ""] ??
                "业务数据安全编辑，内部运行表只读。点击记录查看详情与关联。"}
            </Typography.Text>
          </div>
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              data.refetch();
              tables.refetch();
            }}
          >
            刷新
          </Button>
        </div>
      )}
      {tables.isError && <Alert type="error" title={tables.error.message} />}
      {directory.isError && (
        <Alert type="error" title={`用户昵称加载失败：${directory.error.message}`} />
      )}
      <Card>
        <Space wrap className={styles.toolbar}>
          {!business && (
            <Select<string>
              aria-label="数据表"
              style={{ minWidth: 240 }}
              value={table?.name}
              showSearch
              options={
                group
                  ? available.map((item) => ({
                      value: item.name,
                      label: `${names[item.name] ?? item.name} · ${item.count}`,
                    }))
                  : [
                      ...tableCategories,
                      {
                        label: "其他系统表",
                        tables: available
                          .filter(
                            (item) =>
                              !tableCategories.some((category) =>
                                category.tables.includes(item.name),
                              ),
                          )
                          .map((item) => item.name),
                      },
                    ]
                      .map((category) => ({
                        label: category.label,
                        options: available
                          .filter((item) => category.tables.includes(item.name))
                          .map((item) => ({
                            value: item.name,
                            label: `${names[item.name] ?? item.name} · ${item.count}`,
                          })),
                      }))
                      .filter((category) => category.options.length)
              }
              onChange={(name) => {
                setParams({ table: name });
                setPage(1);
                setSearch("");
                setSearchInput("");
                setSort("");
                setSelected(undefined);
              }}
            />
          )}
          {group === "memories" && !ownerUid && (
            <Select
              aria-label="按用户筛选记忆"
              placeholder="按用户昵称筛选"
              allowClear
              showSearch
              optionFilterProp="label"
              style={{ minWidth: 260 }}
              value={uid || undefined}
              loading={directory.isFetching}
              options={(directory.data ?? []).map((user) => ({
                value: String(user.uid),
                label: userLabel(String(user.uid)),
              }))}
              onChange={(value) => {
                setParams(value ? { uid: value } : {});
                setPage(1);
                setSelected(undefined);
              }}
            />
          )}
          {group === "knowledge" && (
            <>
              <Select
                aria-label="知识类型"
                value={params.get("kind") ?? ""}
                style={{ width: 140 }}
                options={[
                  { value: "", label: "全部类型" },
                  { value: "event", label: "事件" },
                  { value: "concept", label: "概念" },
                ]}
                onChange={(value) => {
                  setParams({ ...Object.fromEntries(params), kind: value });
                  setPage(1);
                }}
              />
              <Select
                aria-label="知识状态"
                value={params.get("status") ?? ""}
                style={{ width: 160 }}
                options={["", "active", "resolved", "ended", "cancelled", "retracted"].map(
                  (value) => ({
                    value,
                    label: value ? human(value) : "全部状态",
                  }),
                )}
                onChange={(value) => {
                  setParams({ ...Object.fromEntries(params), status: value });
                  setPage(1);
                }}
              />
            </>
          )}
          {["experiences", "concepts", "archives", "rules"].includes(group ?? "") && (
            <>
              {(group === "experiences"
                ? [
                    {
                      field: "lifecycle",
                      label: "经历生命周期",
                      values: ["ongoing", "completed", "cancelled"],
                    },
                    {
                      field: "validity",
                      label: "经历有效性",
                      values: ["valid", "disputed", "retracted"],
                    },
                  ]
                : group === "archives"
                  ? [
                      {
                        field: "destination",
                        label: "迁移去向",
                        values: ["experience", "user_memory", "setting_review", "diary_archive"],
                      },
                    ]
                  : [
                      {
                        field: "status",
                        label: group === "rules" ? "设定审批状态" : "概念状态",
                        values:
                          group === "rules"
                            ? ["pending", "active", "rejected", "retracted"]
                            : ["active", "retracted"],
                      },
                    ]
              ).map(({ field, label, values }) => (
                <Select
                  key={field}
                  aria-label={label}
                  value={params.get(field) ?? ""}
                  style={{ minWidth: 160 }}
                  options={[
                    { value: "", label: `全部${label}` },
                    ...values.map((value) => ({ value, label: human(value) })),
                  ]}
                  onChange={(value) => {
                    setParams({ ...Object.fromEntries(params), [field]: value });
                    setPage(1);
                    setSelected(undefined);
                  }}
                />
              ))}
            </>
          )}
          <Input.Search
            aria-label="搜索记录"
            placeholder="搜索文本字段…"
            value={relationSearch ?? searchInput}
            onChange={(event) => {
              if (!ownerUid) {
                const next = new URLSearchParams(params);
                next.delete("field");
                next.delete("search");
                setParams(next);
              }
              setSearchInput(event.target.value);
            }}
            onSearch={() => {
              setSearch(searchInput);
              setPage(1);
            }}
            allowClear
            style={{ width: 280 }}
          />
          <Tag color={table?.writable ? "green" : "default"}>
            {table?.writable ? "业务 CRUD" : "只读"}
          </Tag>
          {table?.writable && (
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openEdit("create")}>
              新增
            </Button>
          )}
        </Space>
        {data.isError && <Alert type="error" title={data.error.message} showIcon />}
        <DataDisplay
          rows={data.data?.rows ?? []}
          rowKey={(row) => row.revision}
          loading={data.isFetching}
          pageSize={25}
          pagination={{ current: page, total: data.data?.total ?? 0, onChange: setPage }}
          simpleToolbar={
            <>
              <Select
                aria-label="简单显示排序字段"
                placeholder="默认排序"
                allowClear
                value={effectiveSort || undefined}
                style={{ minWidth: 140 }}
                options={table?.columns.map((column) => ({
                  value: column.name,
                  label: labels[column.name] ?? column.name,
                }))}
                onChange={(value) => {
                  setSort(value ?? "");
                  setPage(1);
                }}
              />
              <Select
                aria-label="简单显示排序方向"
                value={direction}
                options={[
                  { value: "desc", label: "降序" },
                  { value: "asc", label: "升序" },
                ]}
                onChange={(value) => {
                  setDirection(value);
                  setPage(1);
                }}
              />
            </>
          }
          renderItem={(row) => (
            <RecordSummary
              table={table?.name ?? ""}
              row={row.data}
              userName={userLink}
              actions={
                <>
                  <Button
                    size="small"
                    aria-label="查看详情"
                    icon={<EyeOutlined />}
                    onClick={() => setSelected(row)}
                  />
                  {table?.writable && (
                    <Button
                      size="small"
                      aria-label="编辑记录"
                      icon={<EditOutlined />}
                      onClick={() => openEdit("update", row)}
                    />
                  )}
                </>
              }
            />
          )}
        >
          <Table<DataRow>
            size="middle"
            loading={data.isFetching}
            dataSource={data.data?.rows ?? []}
            rowKey={(row) => row.revision}
            scroll={{ x: "max-content" }}
            pagination={{
              current: page,
              pageSize: 25,
              total: data.data?.total ?? 0,
              showSizeChanger: false,
              showTotal: (total) => `共 ${total} 条`,
              onChange: setPage,
            }}
            onChange={(_pagination, _filters, sorter, extra) => {
              if (extra.action === "sort" && !Array.isArray(sorter)) {
                setSort(sorter.order ? String(sorter.columnKey) : "");
                setDirection(sorter.order === "ascend" ? "asc" : "desc");
                setPage(1);
              }
            }}
            columns={[
              {
                title: "操作",
                key: "actions",
                fixed: "left",
                width: 100,
                render: (_, row) => (
                  <Space>
                    <Button
                      type="text"
                      size="small"
                      aria-label="查看详情"
                      icon={<EyeOutlined />}
                      onClick={() => setSelected(row)}
                    />
                    {table?.writable && (
                      <Button
                        type="text"
                        size="small"
                        aria-label="编辑记录"
                        icon={<EditOutlined />}
                        onClick={() => openEdit("update", row)}
                      />
                    )}
                  </Space>
                ),
              },
              ...(business
                ? (
                    viewColumns[group ?? ""] ??
                    (group === "users"
                      ? ["nickname", "uid", "timezone"]
                      : [
                          "subject_uid",
                          "content",
                          "kind",
                          "importance",
                          "confidence",
                          "status",
                          "recorded_at",
                        ])
                  ).map((name) => ({
                    title: labels[name] ?? name,
                    key: name,
                    dataIndex: ["data", name],
                    sorter: table?.columns.some((column) => column.name === name) ?? false,
                    sortOrder:
                      effectiveSort === name
                        ? direction === "asc"
                          ? ("ascend" as const)
                          : ("descend" as const)
                        : null,
                    width: name === "content" || name === "summary" ? 320 : 180,
                    render: (_: unknown, row: DataRow) => {
                      const value = displayValue(row.data, name);
                      return name === "subject_uid"
                        ? userLink(String(value))
                        : name.endsWith("_at")
                          ? stamp(value)
                          : cell(
                              [
                                "kind",
                                "confidence",
                                "status",
                                "category",
                                "lifecycle",
                                "validity",
                                "destination",
                                "operation",
                              ].includes(name)
                                ? human(value)
                                : (value ?? "未设置"),
                            );
                    },
                  }))
                : (data.data?.columns ?? [])
                    .filter((c) => !["source_json", "document_json", "vector"].includes(c.name))
                    .map((column) => ({
                      title: column.name,
                      dataIndex: ["data", column.name],
                      key: column.name,
                      width: 180,
                      sorter: true,
                      render: cell,
                    }))),
            ]}
          />
        </DataDisplay>
      </Card>
      {!business && (
        <Card title="表结构与关联" size="small">
          <Space wrap>
            {table?.columns.map((c) => (
              <Tag key={c.name}>
                {c.pk ? "🔑 " : ""}
                {c.name} <Typography.Text type="secondary">{c.type}</Typography.Text>
              </Tag>
            ))}
          </Space>
          {table?.foreignKeys.map((fk) => (
            <div key={`${fk.from}-${fk.table}`} className={styles.relation}>
              {fk.from} →{" "}
              <Button
                type="link"
                onClick={() => {
                  openRelation(new URLSearchParams({ table: fk.table }));
                }}
              >
                {fk.table}.{fk.to}
              </Button>
            </div>
          ))}
        </Card>
      )}
      <Drawer
        title={`${names[table?.name ?? ""] ?? table?.name} · 记录详情`}
        open={Boolean(selected)}
        onClose={() => {
          setSelected(undefined);
          if (group === "users" && uid) setParams({});
        }}
        size="large"
      >
        {business && selected ? (
          <>
            {knowledgeView ? (
              <>
                {documentOf(selected.data) ? (
                  <ReadableFields value={documentOf(selected.data)!} userName={userLink} />
                ) : (
                  <Alert type="warning" title="知识数据格式异常，无法展示" />
                )}
                <KnowledgeRelated
                  id={String(selected.data.id)}
                  version={selected.data.version}
                  kind={selected.data.kind}
                  userName={userLink}
                />
              </>
            ) : group === "archives" ? (
              <>
                <ReadableFields
                  value={Object.fromEntries(
                    Object.entries(selected.data).filter(
                      ([key]) => !["document_json", "revisions_json"].includes(key),
                    ),
                  )}
                  userName={userLink}
                />
                <Typography.Title level={5}>迁移前原文</Typography.Title>
                <ReadableFields
                  value={documentOf(selected.data) ?? { error: "原文格式异常" }}
                  userName={userLink}
                />
                <ReadableFields
                  value={{ revisions_json: selected.data.revisions_json }}
                  userName={userLink}
                />
              </>
            ) : (
              <ReadableFields
                value={Object.fromEntries(
                  Object.entries(selected.data).filter(
                    ([key]) => !["source_json", "search_text"].includes(key),
                  ),
                )}
                userName={userLink}
              />
            )}
            {group === "users" && (
              <>
                <Typography.Title level={4}>个人记忆</Typography.Title>
                <DataBrowser
                  key={String(selected.data.uid)}
                  group="memories"
                  ownerUid={String(selected.data.uid)}
                />
              </>
            )}
          </>
        ) : (
          <Descriptions
            column={1}
            bordered
            size="small"
            items={Object.entries(selected?.data ?? {}).map(([key, value]) => ({
              key,
              label: key,
              children: (
                <pre className={styles.detailText}>
                  {typeof value === "string" ? value : pretty(value)}
                </pre>
              ),
            }))}
          />
        )}
        {!business &&
          table?.foreignKeys.map((fk) => (
            <Button
              key={`${fk.from}-${fk.table}`}
              onClick={() => {
                const value = selected?.data[fk.from];
                openRelation(
                  new URLSearchParams({
                    table: fk.table,
                    field: fk.to,
                    search: String(value ?? ""),
                  }),
                );
              }}
            >
              查看关联 {fk.table}
            </Button>
          ))}
        {selected && table?.writable && (
          <Space wrap className={styles.toolbar}>
            <Button onClick={() => openEdit("update", selected)}>编辑</Button>
            <Button danger onClick={() => openEdit("delete", selected)}>
              删除 / 撤销
            </Button>
            {table.name === "bot_rules" && selected.data.status === "pending" && (
              <>
                <Button onClick={() => openEdit("approve", selected)}>批准规则</Button>
                <Button onClick={() => openEdit("reject", selected)}>拒绝规则</Button>
              </>
            )}
          </Space>
        )}
      </Drawer>
      <Modal
        title={`${{ create: "新增", update: "编辑", delete: "删除 / 撤销", approve: "批准", reject: "拒绝" }[editing?.action ?? ""] ?? ""} · ${names[table?.name ?? ""] ?? table?.name}`}
        open={Boolean(editing)}
        onCancel={() => setEditing(undefined)}
        onOk={save}
        okText="确认提交"
        confirmLoading={saving}
        okButtonProps={{ disabled: confirm !== "确认", danger: editing?.action === "delete" }}
        width={760}
      >
        <Alert
          type="warning"
          showIcon
          title="此操作会修改生产数据"
          description={
            table?.name === "knowledge_records"
              ? "自身经历/概念保留直接消息证据与版本校验，修改同事务同步结构化记录与检索投影。编辑 evidence 必须引用真实 runtime_events ID 和原话，不能伪造来源。删除会撤销而非物理删行。"
              : table?.name === "users"
                ? "删除用户会级联删除其记忆；历史群消息仍保留。UID 不可修改。"
                : table?.name === "diary"
                  ? "修改正文不会自动重发；已发布日记不可删除。其它任务执行期间禁止编辑。"
                  : "提交前核对内容。编辑使用版本冲突检测，记忆/观察/规则会遵循修订与撤销语义。"
          }
        />
        {!["delete", "approve", "reject"].includes(editing?.action ?? "") && (
          <>
            <Typography.Paragraph type="secondary" className={styles.toolbar}>
              业务字段 JSON（不是 SQL）。可直接编辑下方字段。
            </Typography.Paragraph>
            <Input.TextArea
              aria-label="业务字段 JSON"
              value={editor}
              onChange={(event) => setEditor(event.target.value)}
              rows={14}
              className={styles.jsonEditor}
            />
          </>
        )}
        <Typography.Paragraph className={styles.toolbar}>输入“确认”以提交：</Typography.Paragraph>
        <Input
          aria-label="操作确认"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          placeholder="确认"
          autoComplete="off"
        />
      </Modal>
    </Space>
  );
}
