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
import { api, pretty, stamp } from "./api";
import styles from "./styles.module.css";

const actions = [
  {
    action: "pause",
    name: "暂停主动发言",
    description: "保留被动回复；正在进行的主动交付也会受到暂停约束。",
  },
  { action: "resume", name: "恢复主动发言", description: "恢复现有主动检查器，不新增定时问候。" },
  {
    action: "diary-preview",
    name: "日记预览",
    description: "生成选定日期的预览，不保存、不发布。",
    date: true,
  },
  {
    action: "diary-publish",
    name: "补生成 / 补发日记",
    description: "仅昨天及更早日期，按现有发布账本补齐。会实际发送！",
    date: true,
    danger: true,
  },
  {
    action: "wordcloud",
    name: "词云预览",
    description: "在网页查看选定日期词云，不发送群消息。",
    date: true,
  },
  {
    action: "backup",
    name: "加密数据库备份",
    description: "复用在线快照、加密、保留策略及管理员私信交付。",
  },
  {
    action: "voice",
    name: "コハク语音预听",
    description: "四种日语风格，网页预听；共享现有并发与 15 秒冷却。",
  },
  {
    action: "index",
    name: "补齐知识索引",
    description: "处理一批最多 8 条缺失或过期的事件/概念索引；不索引原始群聊。",
  },
  {
    action: "reset",
    name: "清空会话上下文",
    description: "与 /reset 一致，保留长期用户记忆、事件和概念。",
    danger: true,
  },
  {
    action: "diagnostics",
    name: "运行诊断",
    description: "检查 SQLite 完整性、runtime 和已配置功能状态。",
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
interface Log {
  seq: number;
  time: number;
  level: number;
  message: string;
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
      {!value.audio && !value.image && !value.text && (
        <pre className={styles.code}>{pretty(value)}</pre>
      )}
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
  const [live, setLive] = useState(true);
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
  const logs = useQuery({
    queryKey: ["logs"],
    queryFn: () => api<Log[]>("admin/logs"),
    refetchInterval: live ? 3000 : false,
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
      />
      <Row gutter={[16, 16]}>
        {actions.map((action) => (
          <Col xs={24} md={12} xl={8} key={action.action}>
            <Card className={styles.actionCard} title={action.name}>
              <Typography.Paragraph type="secondary">{action.description}</Typography.Paragraph>
              <Button
                danger={action.danger}
                onClick={() => {
                  setSelected(action);
                  setDate(null);
                  setConfirm("");
                }}
              >
                打开操作
              </Button>
            </Card>
          </Col>
        ))}
      </Row>
      <Card title="任务记录" extra={<Tag>每 3 秒更新</Tag>}>
        {jobs.isError && <Alert type="error" title={jobs.error.message} />}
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
                  color={value === "success" ? "green" : value === "running" ? "processing" : "red"}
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
          pagination={{ pageSize: 6, showSizeChanger: false }}
        />
      </Card>
      <Card
        title="实时脱敏日志"
        extra={<Button onClick={() => setLive(!live)}>{live ? "暂停刷新" : "继续刷新"}</Button>}
      >
        <Typography.Paragraph type="secondary">
          仅显示最近进程日志摘要；不包含结构化参数、堆栈、原始聊天或密钥。机器人重启后日志窗口重新开始。
        </Typography.Paragraph>
        {logs.isError && <Alert type="error" title={logs.error.message} />}
        <div className={styles.logWindow} aria-label="运行日志">
          {(logs.data ?? []).map((line) => (
            <div key={line.seq} className={line.level >= 40 ? styles.logWarn : undefined}>
              <span>{stamp(line.time)}</span>{" "}
              <Tag color={line.level >= 50 ? "red" : line.level >= 40 ? "orange" : "default"}>
                {line.level >= 50 ? "ERROR" : line.level >= 40 ? "WARN" : "INFO"}
              </Tag>{" "}
              {line.message}
            </div>
          ))}
          {!logs.data?.length && <Typography.Text type="secondary">暂无日志</Typography.Text>}
        </div>
      </Card>
      <Modal
        title={selected?.name}
        open={Boolean(selected)}
        onCancel={() => setSelected(undefined)}
        onOk={launch}
        confirmLoading={busy}
        okText="提交任务"
        okButtonProps={{ disabled: confirm !== "确认", danger: selected?.danger }}
      >
        <Typography.Paragraph>{selected?.description}</Typography.Paragraph>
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
        <Table
          rowKey="id"
          dataSource={data.data ?? []}
          loading={data.isPending}
          scroll={{ x: 700 }}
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
      </Card>
    </Space>
  );
}
