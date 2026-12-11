import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Card,
  Col,
  Descriptions,
  Row,
  Space,
  Statistic,
  Tag,
  Typography,
} from "antd";
import { ReloadOutlined } from "@ant-design/icons";
import * as echarts from "echarts";
import { api, pretty, stamp } from "./api";
import styles from "./styles.module.css";

interface Metric {
  hour: string;
  turns: number;
  input: number;
  output: number;
  cached: number;
  latency: number;
  errors: number;
}
interface Status {
  version: string;
  uptime: number;
  memory: number;
  time: number;
  timezone: string;
  runtime: { running: boolean; dirty: boolean; debouncing: boolean; quietRemainingMs: number };
  proactive: Record<string, unknown>;
  proactivePaused: boolean;
  taskRunning: boolean;
  metrics: Metric[];
}
function Trend({ metrics }: { metrics: Metric[] }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chart = echarts.init(ref.current!);
    chart.setOption({
      color: ["#47786b", "#c7934a"],
      tooltip: { trigger: "axis" },
      legend: { data: ["AI 轮次", "Token"] },
      grid: { left: 50, right: 60, bottom: 35, top: 45 },
      xAxis: {
        type: "category",
        data: metrics.map((m) =>
          new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit" }).format(
            new Date(m.hour),
          ),
        ),
      },
      yAxis: [{ type: "value", minInterval: 1 }, { type: "value" }],
      series: [
        {
          name: "AI 轮次",
          type: "bar",
          data: metrics.map((m) => m.turns),
          itemStyle: { borderRadius: [4, 4, 0, 0] },
        },
        {
          name: "Token",
          type: "line",
          smooth: true,
          yAxisIndex: 1,
          data: metrics.map((m) => (m.input ?? 0) + (m.output ?? 0)),
        },
      ],
    });
    const observer = new ResizeObserver(() => chart.resize());
    observer.observe(ref.current!);
    return () => {
      observer.disconnect();
      chart.dispose();
    };
  }, [metrics]);
  return <div ref={ref} className={styles.chart} />;
}
export function Overview() {
  const status = useQuery({
    queryKey: ["status"],
    queryFn: () => api<Status>("admin/status"),
    refetchInterval: 5000,
  });
  if (status.isError)
    return (
      <Alert type="error" showIcon title="无法获取机器人状态" description={status.error.message} />
    );
  const value = status.data;
  const metrics = value?.metrics ?? [];
  const total = metrics.reduce(
    (a, m) => ({
      turns: a.turns + m.turns,
      tokens: a.tokens + (m.input ?? 0) + (m.output ?? 0),
      cached: a.cached + (m.cached ?? 0),
      input: a.input + (m.input ?? 0),
      errors: a.errors + m.errors,
      latency: a.latency + (m.latency ?? 0) * m.turns,
    }),
    { turns: 0, tokens: 0, cached: 0, input: 0, errors: 0, latency: 0 },
  );
  return (
    <Space orientation="vertical" size={24} className={styles.full}>
      <div className={styles.pageHeading}>
        <div>
          <Typography.Text type="secondary">OVERVIEW / 最近 24 小时</Typography.Text>
          <Typography.Title level={2}>猫猫的运行日常</Typography.Title>
          <Typography.Text type="secondary">
            真实运行状态、对话趋势与任务健康，一目了然。
          </Typography.Text>
        </div>
        <Button icon={<ReloadOutlined />} onClick={() => status.refetch()}>
          刷新
        </Button>
      </div>
      <Row gutter={[16, 16]}>
        {[
          [
            "运行时间",
            value
              ? `${Math.floor(value.uptime / 3600)}h ${Math.floor((value.uptime % 3600) / 60)}m`
              : "—",
          ],
          ["AI 对话轮次", total.turns],
          ["累计 Token", total.tokens],
          [
            "输入缓存命中",
            total.input ? `${Math.round((total.cached / total.input) * 100)}%` : "—",
          ],
        ].map(([title, count]) => (
          <Col xs={12} xl={6} key={title}>
            <Card loading={status.isPending}>
              <Statistic title={title} value={count} />
            </Card>
          </Col>
        ))}
      </Row>
      <Row gutter={[20, 20]}>
        <Col xs={24} xl={16}>
          <Card title="对话活跃度" extra={<Tag>24H</Tag>}>
            <Trend metrics={metrics} />
          </Card>
        </Col>
        <Col xs={24} xl={8}>
          <Card title="当前运行状态" loading={status.isPending}>
            <Descriptions
              column={1}
              items={[
                { key: "version", label: "版本", children: value?.version },
                {
                  key: "state",
                  label: "回复任务",
                  children: (
                    <Tag color={value?.runtime.running ? "processing" : "green"}>
                      {value?.runtime.running ? "运行中" : "空闲"}
                    </Tag>
                  ),
                },
                {
                  key: "debounce",
                  label: "防抖 / 待处理",
                  children: `${value?.runtime.debouncing ? "是" : "否"} / ${value?.runtime.dirty ? "是" : "否"}`,
                },
                {
                  key: "proactive",
                  label: "主动发言",
                  children: (
                    <Tag color={value?.proactivePaused ? "orange" : "green"}>
                      {value?.proactivePaused ? "已暂停" : "已启用"}
                    </Tag>
                  ),
                },
                {
                  key: "quiet",
                  label: "静默剩余",
                  children: `${Math.ceil((value?.runtime.quietRemainingMs ?? 0) / 1000)} 秒`,
                },
                {
                  key: "memory",
                  label: "进程内存",
                  children: `${Math.round((value?.memory ?? 0) / 1024 / 1024)} MiB`,
                },
                {
                  key: "latency",
                  label: "平均耗时",
                  children: total.turns ? `${Math.round(total.latency / total.turns)} ms` : "—",
                },
                { key: "errors", label: "失败轮次", children: total.errors },
                { key: "time", label: "更新时间", children: stamp(value?.time) },
              ]}
            />
          </Card>
        </Col>
      </Row>
      <Card title="主动检查健康详情">
        <pre className={styles.code}>{pretty(value?.proactive ?? {})}</pre>
      </Card>
    </Space>
  );
}
