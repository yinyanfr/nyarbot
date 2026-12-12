import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  DatePicker,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  type DatePickerProps,
} from "antd";
import { api, stamp } from "./api";
import { ReadableFields } from "./readable";
import styles from "./styles.module.css";
import { DataDisplay } from "./data-display";

const actions = [
  {
    action: "pause",
    name: "暂停主动发言",
    openLabel: "设置主动暂停",
    submitLabel: "确认暂停主动发言",
    effect: "修改运行状态",
    description: "保留被动回复；正在进行的主动交付也会受到暂停约束。",
  },
  {
    action: "resume",
    name: "恢复主动发言",
    openLabel: "设置主动恢复",
    submitLabel: "确认恢复主动发言",
    effect: "修改运行状态",
    description: "恢复并重新调度主动检查，不保证立即发言，不新增定时问候。",
  },
  {
    action: "diary-preview",
    name: "日记预览",
    openLabel: "配置日记预览",
    submitLabel: "生成日记预览",
    effect: "仅网页预览 · 调用模型",
    description: "生成选定日期的预览，不保存、不发布。",
    date: true,
  },
  {
    action: "diary-publish",
    name: "补生成 / 补发日记",
    openLabel: "配置日记补发",
    submitLabel: "确认补生成并发布",
    effect: "保存数据 · 真实外部交付",
    description: "仅昨天及更早日期，按现有发布账本补齐。会实际发送！",
    date: true,
    danger: true,
  },
  {
    action: "wordcloud",
    name: "词云预览",
    openLabel: "选择词云日期",
    submitLabel: "生成词云预览",
    effect: "仅网页预览",
    description: "在网页查看选定日期词云，不发送群消息。",
    date: true,
  },
  {
    action: "backup",
    name: "加密数据库备份",
    openLabel: "查看备份说明",
    submitLabel: "创建并私信备份",
    effect: "写入备份 · 真实管理员私信",
    description:
      "创建机器人数据库在线快照并加密，按现有策略保留文件，并通过 Telegram 私信交付管理员。不含网站会话与审计数据库。",
  },
  {
    action: "voice",
    name: "コハク语音预听",
    openLabel: "配置语音预听",
    submitLabel: "合成预听音频",
    effect: "仅网页播放 · 预听独立冷却 15 秒",
    description:
      "按所选日语台词和四种风格合成音频，在任务结果中播放，不发群消息；共享合成并发，预听独立冷却 15 秒。",
  },
  {
    action: "index",
    name: "补齐知识索引",
    openLabel: "查看索引任务",
    submitLabel: "处理一批知识索引",
    effect: "写入索引 · 调用嵌入服务",
    description: "处理一批最多 8 条缺失或过期的事件/概念索引；不索引原始群聊。",
  },
  {
    action: "reset",
    name: "清空会话上下文",
    openLabel: "查看重置范围",
    submitLabel: "确认清空会话上下文",
    effect: "清空短期上下文",
    description:
      "与 /reset 一致，清空会话历史与上下文摘要，保留长期用户记忆、事件和概念。机器人正忙时拒绝执行。",
    danger: true,
  },
  {
    action: "diagnostics",
    name: "运行诊断",
    openLabel: "查看诊断说明",
    submitLabel: "执行只读诊断",
    effect: "只读检查",
    description:
      "检查 SQLite 完整性、会话运行状态、主动检查器及已配置功能。结果显示在网页，不自动修复、不重启服务、不发送消息。",
  },
];
interface Job {
  id: string;
  ts: number;
  actor: string;
  action: string;
  status: string;
  result: string | null;
}
function JobResult({ result }: { result: string | null }) {
  if (!result) return <Typography.Text type="secondary">等待结果…</Typography.Text>;
  let value: { text?: string; audio?: { data: string }; image?: string } | undefined;
  try {
    value = JSON.parse(result);
  } catch {
    /* interrupted/failed messages are plain text */
  }
  if (!value || typeof value !== "object") return <pre className={styles.code}>{result}</pre>;
  return (
    <Space orientation="vertical" className={styles.full}>
      {value.text && <pre className={styles.detailText}>{value.text}</pre>}
      {value.audio && (
        <audio aria-label="语音预听" controls src={`data:audio/ogg;base64,${value.audio.data}`} />
      )}
      {value.image && (
        <img
          className={styles.previewImage}
          alt="词云预览"
          src={`data:image/png;base64,${value.image}`}
        />
      )}
      {!value.audio && !value.image && !value.text && <ReadableFields value={value} />}
    </Space>
  );
}
export function Console() {
  const { message } = App.useApp();
  const [selected, setSelected] = useState<(typeof actions)[number]>();
  const [date, setDate] = useState<Exclude<DatePickerProps["value"], unknown[]>>(null);
  const [destination, setDestination] = useState("");
  const [text, setText] = useState("こんにちは、コハクです。");
  const [style, setStyle] = useState("ノーマル");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<Job>();
  const jobs = useQuery({
    queryKey: ["jobs"],
    queryFn: () => api<Job[]>("admin/jobs"),
    refetchInterval: 3000,
  });
  const jobDetail = useQuery({
    queryKey: ["job", view?.id],
    queryFn: () => api<Job | null>(`admin/job?id=${encodeURIComponent(view!.id)}`),
    enabled: Boolean(view),
    refetchInterval: view ? 3000 : false,
  });
  const currentView = jobDetail.data ?? view;
  async function launch() {
    setBusy(true);
    try {
      await api("admin/task", {
        action: selected!.action,
        confirm,
        ...(selected?.date && date ? { date: date.format("YYYY-MM-DD") } : {}),
        ...(selected?.action === "diary-publish" && destination ? { destination } : {}),
        ...(selected?.action === "voice" ? { text, style } : {}),
      });
      message.success("任务已提交，请在任务记录查看结果");
      setSelected(undefined);
      await jobs.refetch();
    } catch (error) {
      message.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Space orientation="vertical" size={24} className={styles.full}>
      <div className={styles.pageHeading}>
        <div>
          <Typography.Text type="secondary">OPERATIONS</Typography.Text>
          <Typography.Title level={2}>功能控制台</Typography.Title>
          <Typography.Text type="secondary">
            明确的操作，可追踪的结果。没有 Shell，没有任意 SQL。
          </Typography.Text>
        </div>
      </div>
      <Alert
        showIcon
        type="info"
        title="所有操作需要确认，任务串行执行；发布、备份交付会真实发送 Telegram 消息。"
        description="卡片按钮只打开配置或确认窗口，不会立即执行。输入“确认”并点击窗口内的执行按钮后，才会提交任务；结果在下方任务记录查看。"
      />
      <Row gutter={[16, 16]}>
        {actions.map((action) => (
          <Col xs={24} md={12} xl={8} key={action.action}>
            <Card className={styles.actionCard} title={action.name}>
              <Tag>{action.effect}</Tag>
              <Typography.Paragraph type="secondary">{action.description}</Typography.Paragraph>
              <Button
                danger={action.danger}
                onClick={() => {
                  setSelected(action);
                  setDate(null);
                  setConfirm("");
                }}
              >
                {action.openLabel}
              </Button>
            </Card>
          </Col>
        ))}
      </Row>
      <Card title="任务记录" extra={<Tag>每 3 秒更新</Tag>}>
        {jobs.isError && <Alert type="error" title={jobs.error.message} />}
        <DataDisplay
          rows={jobs.data ?? []}
          rowKey={(job) => job.id}
          loading={jobs.isPending}
          pageSize={6}
          renderItem={(job) => (
            <>
              <div className={styles.simpleRecordHeading}>
                <Typography.Text strong>
                  {actions.find((a) => a.action === job.action)?.name ?? job.action}
                </Typography.Text>
                <Tag
                  color={
                    job.status === "success"
                      ? "green"
                      : job.status === "running"
                        ? "processing"
                        : "red"
                  }
                >
                  {job.status}
                </Tag>
              </div>
              <Typography.Text type="secondary">{stamp(job.ts)}</Typography.Text>
              <Button type="link" onClick={() => setView(job)}>
                查看结果
              </Button>
            </>
          )}
        >
          {(pagination) => (
            <Table<Job>
              rowKey="id"
              size="small"
              dataSource={jobs.data ?? []}
              loading={jobs.isPending}
              scroll={{ x: 600 }}
              columns={[
                { title: "时间", dataIndex: "ts", render: stamp },
                {
                  title: "任务",
                  dataIndex: "action",
                  render: (value: string) => actions.find((a) => a.action === value)?.name ?? value,
                },
                {
                  title: "状态",
                  dataIndex: "status",
                  render: (value: string) => (
                    <Tag
                      color={
                        value === "success" ? "green" : value === "running" ? "processing" : "red"
                      }
                    >
                      {value}
                    </Tag>
                  ),
                },
                {
                  title: "结果",
                  render: (_, job) => (
                    <Button type="link" onClick={() => setView(job)}>
                      查看结果
                    </Button>
                  ),
                },
              ]}
              pagination={{ ...pagination, showSizeChanger: false }}
            />
          )}
        </DataDisplay>
      </Card>
      <Modal
        title={selected?.name}
        open={Boolean(selected)}
        onCancel={() => setSelected(undefined)}
        onOk={launch}
        confirmLoading={busy}
        okText={selected?.submitLabel ?? "确认执行"}
        okButtonProps={{ disabled: confirm !== "确认", danger: selected?.danger }}
      >
        <Typography.Paragraph>{selected?.description}</Typography.Paragraph>
        <Alert
          type={selected?.danger || selected?.action === "backup" ? "warning" : "info"}
          showIcon
          title={selected?.effect}
          description="当前仅在查看操作说明，尚未执行。确认提交后任务串行运行，关闭窗口不代表取消已提交的任务。"
        />
        <Space orientation="vertical" size={16} className={styles.full}>
          {selected?.date && (
            <DatePicker
              aria-label="任务日期"
              value={date}
              onChange={setDate}
              placeholder="日期（留空为今天；补发请选择昨天或更早）"
              style={{ width: "100%" }}
            />
          )}
          {selected?.action === "diary-publish" && (
            <Select
              aria-label="发布目的地"
              value={destination}
              onChange={setDestination}
              options={[
                { value: "", label: "所有已配置目的地（已有记录不会重复发送）" },
                { value: "channel", label: "仅频道" },
                { value: "github", label: "仅 GitHub / 网站" },
              ]}
              style={{ width: "100%" }}
            />
          )}
          {selected?.action === "voice" && (
            <>
              <Input.TextArea
                aria-label="日语台词"
                value={text}
                maxLength={120}
                rows={3}
                onChange={(event) => setText(event.target.value)}
              />
              <Select
                aria-label="语音风格"
                value={style}
                onChange={setStyle}
                options={["ノーマル", "あまあま", "せつなめ", "ねむたい"].map((value) => ({
                  value,
                  label: value,
                }))}
                style={{ width: "100%" }}
              />
              <Typography.Text type="secondary">
                只合成日语，不发送群消息。AivisSpeech: コハク
              </Typography.Text>
            </>
          )}
          <Input
            aria-label="任务确认"
            placeholder="输入“确认”"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </Space>
      </Modal>
      <Modal
        title="任务结果"
        open={Boolean(view)}
        onCancel={() => setView(undefined)}
        footer={<Button onClick={() => setView(undefined)}>关闭</Button>}
        width={800}
      >
        <Tag>{currentView?.status}</Tag>
        <JobResult result={currentView?.result ?? null} />
      </Modal>
    </Space>
  );
}
interface AuditRow {
  id: number;
  ts: number;
  actor: string;
  action: string;
  target: string;
  result: string;
}
export function Audit() {
  const data = useQuery({
    queryKey: ["audit"],
    queryFn: () => api<AuditRow[]>("admin/audit"),
    refetchInterval: 10000,
  });
  return (
    <Space orientation="vertical" size={20} className={styles.full}>
      <Typography.Title level={2}>操作审计</Typography.Title>
      <Alert
        type="info"
        showIcon
        title="保留操作人、时间、操作对象和结果；不记录密钥或整份敏感正文。显示最近 200 条。"
      />
      {data.isError && <Alert type="error" title={data.error.message} />}
      <Card>
        <DataDisplay
          rows={data.data ?? []}
          rowKey={(row) => row.id}
          loading={data.isPending}
          renderItem={(row) => (
            <>
              <div className={styles.simpleRecordHeading}>
                <Typography.Text strong>{row.action}</Typography.Text>
                <Tag color={row.result === "success" ? "green" : "default"}>{row.result}</Tag>
              </div>
              <Typography.Paragraph className={styles.simpleContent}>
                对象：{row.target}
              </Typography.Paragraph>
              <div className={styles.simpleMeta}>
                操作人：{row.actor}
                <br />
                时间：{stamp(row.ts)}
              </div>
            </>
          )}
        >
          {(pagination) => (
            <Table
              rowKey="id"
              dataSource={data.data ?? []}
              loading={data.isPending}
              scroll={{ x: 700 }}
              pagination={{ ...pagination, showSizeChanger: false }}
              columns={[
                { title: "时间", dataIndex: "ts", render: stamp },
                { title: "Telegram ID", dataIndex: "actor" },
                { title: "操作", dataIndex: "action" },
                { title: "对象", dataIndex: "target" },
                {
                  title: "结果",
                  dataIndex: "result",
                  render: (value: string) => (
                    <Tag color={value === "success" ? "green" : "default"}>{value}</Tag>
                  ),
                },
              ]}
            />
          )}
        </DataDisplay>
      </Card>
    </Space>
  );
}
