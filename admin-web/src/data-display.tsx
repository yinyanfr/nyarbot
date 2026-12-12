import { useState, type ReactNode } from "react";
import { Card, Empty, Grid, Pagination, Segmented, Space, Spin } from "antd";
import { TableOutlined, UnorderedListOutlined } from "@ant-design/icons";
import styles from "./styles.module.css";

interface DisplayPagination {
  current: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
}

/** Both views use the same rows; only client-paginated collections are sliced here. */
export function DataDisplay<T>({
  rows,
  rowKey,
  renderItem,
  loading,
  children,
  pageSize = 10,
  pagination,
  simpleToolbar,
}: {
  rows: T[];
  rowKey: (row: T) => string | number;
  renderItem: (row: T) => ReactNode;
  loading?: boolean;
  children: ReactNode | ((pagination: DisplayPagination) => ReactNode);
  pageSize?: number;
  pagination?: { current: number; total: number; onChange: (page: number) => void };
  simpleToolbar?: ReactNode;
}) {
  const screens = Grid.useBreakpoint();
  const [choice, setChoice] = useState<"normal" | "simple">();
  const [page, setPage] = useState(1);
  const desktop = screens.md ?? window.matchMedia("(min-width: 768px)").matches;
  const mode = choice ?? (desktop ? "normal" : "simple");
  const current =
    pagination?.current ?? Math.min(page, Math.max(1, Math.ceil(rows.length / pageSize)));
  const visible = pagination ? rows : rows.slice((current - 1) * pageSize, current * pageSize);
  const sharedPagination: DisplayPagination = {
    current,
    pageSize,
    total: pagination?.total ?? rows.length,
    onChange: pagination?.onChange ?? setPage,
  };
  return (
    <div className={styles.dataDisplay}>
      <Space wrap className={styles.displayToolbar}>
        <Segmented
          aria-label="数据显示方式"
          value={mode}
          options={[
            {
              label: <span className={!desktop ? styles.srOnly : undefined}>正常显示</span>,
              icon: <TableOutlined aria-hidden="true" />,
              tooltip: "正常显示",
              value: "normal",
            },
            {
              label: <span className={!desktop ? styles.srOnly : undefined}>简单显示</span>,
              icon: <UnorderedListOutlined aria-hidden="true" />,
              tooltip: "简单显示",
              value: "simple",
            },
          ]}
          onChange={(value) => setChoice(value as "normal" | "simple")}
        />
        {mode === "simple" && simpleToolbar}
      </Space>
      {mode === "normal" ? (
        typeof children === "function" ? (
          children(sharedPagination)
        ) : (
          children
        )
      ) : (
        <Spin spinning={Boolean(loading)}>
          <div className={styles.simpleRecords} role="list" aria-label="简单数据列表">
            {visible.map((row) => (
              <Card size="small" key={rowKey(row)} role="listitem" className={styles.simpleRecord}>
                {renderItem(row)}
              </Card>
            ))}
          </div>
          {!visible.length && !loading && <Empty description="暂无数据" />}
          <Pagination
            className={styles.simplePagination}
            {...sharedPagination}
            showSizeChanger={false}
            showTotal={(total) => `共 ${total} 条`}
            size="small"
          />
        </Spin>
      )}
    </div>
  );
}
