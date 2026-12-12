import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, Card, Input, Select, Space, Table, Tag, Typography } from "antd";
import { api, stamp } from "./api";
import { ReadableFields } from "./readable";
import styles from "./styles.module.css";
import { DataDisplay } from "./data-display";

interface Log {
  seq: number;
  time: number;
  level: number;
  message: string;
  details?: Record<string, unknown>;
}
const levels = [
  { value: 10, label: "TRACE" },
  { value: 20, label: "DEBUG" },
  { value: 30, label: "INFO" },
  { value: 40, label: "WARN" },
  { value: 50, label: "ERROR" },
  { value: 60, label: "FATAL" },
];

export function Logs() {
  const [live, setLive] = useState(true);
  const [level, setLevel] = useState(0);
  const [search, setSearch] = useState("");
  const logs = useQuery({
    queryKey: ["logs"],
    queryFn: () => api<Log[]>("admin/logs"),
    refetchInterval: live ? 3000 : false,
  });
  const keyword = search.trim().toLocaleLowerCase();
  const rows = (logs.data ?? [])
    .filter(
      (line) =>
        (!level || line.level === level) &&
        (!keyword ||
          `${line.message} ${JSON.stringify(line.details ?? {})}`
            .toLocaleLowerCase()
            .includes(keyword)),
    )
    .toReversed();
  return (
    <Space orientation="vertical" size={24} className={styles.full}>
      <div className={styles.pageHeading}>
        <div>
          <Typography.Text type="secondary">BOT LOGS</Typography.Text>
          <Typography.Title level={2}>运行日志</Typography.Title>
          <Typography.Text type="secondary">
            查看机器人的运行摘要与脱敏诊断，最新记录在前。
          </Typography.Text>
        </div>
      </div>
      <Alert
        showIcon
        type="info"
        title="仅管理员可见 · 只读日志"
        description="每 3 秒刷新，展示内存窗口内最新 100 条；筛选和搜索仅作用于该窗口。机器人重启后重新开始，不是完整历史。仅开放白名单诊断字段，不显示任意载荷、堆栈、证据原话或密钥；已保存的压缩诊断可在数据库 runtime_compactions 查看。"
      />
      <Card
        title="机器人日志"
        extra={
          <Space wrap>
            <Button onClick={() => setLive(!live)}>{live ? "暂停刷新" : "继续刷新"}</Button>
            <Button loading={logs.isFetching} onClick={() => void logs.refetch()}>
              立即刷新
            </Button>
          </Space>
        }
      >
        <Space wrap style={{ marginBottom: 16 }}>
          <Select
            aria-label="日志级别"
            value={level}
            onChange={setLevel}
            options={[{ value: 0, label: "全部级别" }, ...levels]}
            style={{ width: 150 }}
          />
          <Input
            aria-label="搜索日志"
            placeholder="搜索消息、标题或拒绝原因"
            allowClear
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            style={{ width: 280, maxWidth: "100%" }}
          />
          <Tag>{live ? "自动刷新中" : "已暂停自动刷新"}</Tag>
        </Space>
        {logs.isError && <Alert type="error" title={logs.error.message} showIcon />}
        <DataDisplay
          rows={rows}
          rowKey={(line) => line.seq}
          loading={logs.isPending}
          pageSize={20}
          renderItem={(line) => (
            <>
              <Space wrap>
                <Tag color={line.level >= 50 ? "red" : line.level >= 40 ? "orange" : "default"}>
                  {levels.find((item) => item.value === line.level)?.label ?? line.level}
                </Tag>
                <Typography.Text type="secondary">{stamp(line.time)}</Typography.Text>
              </Space>
              <Typography.Paragraph className={styles.simpleContent}>
                {line.message}
              </Typography.Paragraph>
              {line.details && (
                <details>
                  <summary>查看诊断</summary>
                  <ReadableFields value={line.details} />
                </details>
              )}
            </>
          )}
        >
          {(pagination) => (
            <Table<Log>
              rowKey="seq"
              size="small"
              dataSource={rows}
              loading={logs.isPending}
              scroll={{ x: 700 }}
              pagination={{ ...pagination, showSizeChanger: false }}
              locale={{ emptyText: "暂无符合条件的日志" }}
              expandable={{
                rowExpandable: (line) => Boolean(line.details),
                expandedRowRender: (line) => <ReadableFields value={line.details!} />,
              }}
              columns={[
                { title: "时间（北京时间）", dataIndex: "time", width: 190, render: stamp },
                {
                  title: "级别",
                  dataIndex: "level",
                  width: 100,
                  render: (value: number) => (
                    <Tag color={value >= 50 ? "red" : value >= 40 ? "orange" : "default"}>
                      {levels.find((item) => item.value === value)?.label ?? value}
                    </Tag>
                  ),
                },
                {
                  title: "消息（展开查看诊断）",
                  dataIndex: "message",
                  render: (value: string) => (
                    <span style={{ overflowWrap: "anywhere", whiteSpace: "pre-wrap" }}>
                      {value}
                    </span>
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
