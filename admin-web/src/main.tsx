import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from "react-router";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  App as AntApp,
  Alert,
  Avatar,
  Button,
  Card,
  ConfigProvider,
  Layout,
  Menu,
  Result,
  Space,
  Spin,
  Switch,
  Tag,
  Typography,
  theme,
} from "antd";
import zhCN from "antd/locale/zh_CN";
import {
  AppstoreOutlined,
  DatabaseOutlined,
  DashboardOutlined,
  FileTextOutlined,
  LogoutOutlined,
  ReadOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  ThunderboltOutlined,
} from "@ant-design/icons";
import { api, ApiError, setCsrf, type Session } from "./api";
import { Overview } from "./overview";
import { DataBrowser } from "./tables";
import { Console, Audit } from "./console";
import { Logs } from "./logs";
import styles from "./styles.module.css";

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

function Login() {
  const widget = useRef<HTMLDivElement>(null);
  const config = useQuery({
    queryKey: ["login-config"],
    queryFn: () => api<{ botUsername: string; callbackUrl: string }>("config"),
    staleTime: 240_000,
  });
  useEffect(() => {
    if (!config.data || !widget.current) return;
    const host = widget.current;
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    script.setAttribute("data-telegram-login", config.data.botUsername);
    script.setAttribute("data-size", "large");
    script.setAttribute("data-radius", "10");
    script.setAttribute("data-auth-url", config.data.callbackUrl);
    host.append(script);
    return () => {
      host.replaceChildren();
    };
  }, [config.data]);
  return (
    <main className={styles.login}>
      <Card className={styles.loginCard}>
        <div className={styles.brandMark}>N</div>
        <Typography.Title level={2}>你好，这里是 Nyar</Typography.Title>
        <Typography.Paragraph type="secondary">
          连接你的 Telegram，进入猫猫的工作空间。
        </Typography.Paragraph>
        {config.isError ? (
          <Alert
            type="error"
            title="登录服务暂不可用"
            description={config.error.message}
            showIcon
          />
        ) : config.isPending ? (
          <Spin />
        ) : (
          <div ref={widget} className={styles.widget} />
        )}
        <Typography.Paragraph className={styles.loginHint} type="secondary">
          所有用户均可登录 · 管理功能仅向管理员开放
        </Typography.Paragraph>
      </Card>
    </main>
  );
}

const navItems = [
  { key: "/", icon: <DashboardOutlined />, label: "概览" },
  { key: "/users", icon: <TeamOutlined />, label: "用户查看器" },
  { key: "/memories", icon: <ReadOutlined />, label: "用户记忆" },
  { key: "/experiences", icon: <ReadOutlined />, label: "猫的自身经历" },
  { key: "/concepts", icon: <ReadOutlined />, label: "群内概念" },
  { key: "/rules", icon: <SafetyCertificateOutlined />, label: "授权设定" },
  { key: "/diary", icon: <FileTextOutlined />, label: "日记与观察" },
  { key: "/archives", icon: <DatabaseOutlined />, label: "旧事件迁移档案" },
  { key: "/database", icon: <DatabaseOutlined />, label: "数据库浏览器" },
  { key: "/console", icon: <ThunderboltOutlined />, label: "功能控制台" },
  { key: "/logs", icon: <FileTextOutlined />, label: "运行日志" },
  { key: "/audit", icon: <AppstoreOutlined />, label: "操作审计" },
];

function Workspace({ session, logout }: { session: Session; logout: () => Promise<void> }) {
  const location = useLocation();
  if (session.user.role !== "admin") {
    return (
      <main className={styles.login}>
        <Card className={styles.loginCard}>
          <Avatar size={64} src={session.user.photo || undefined}>
            {session.user.name[0]}
          </Avatar>
          <Result
            status="info"
            title={`欢迎你，${session.user.name}`}
            subTitle="用户功能建设中，敬请期待。"
            extra={<Button onClick={logout}>退出登录</Button>}
          />
        </Card>
      </main>
    );
  }
  return (
    <Layout className={styles.workspace}>
      <Layout.Sider
        breakpoint="lg"
        collapsedWidth={64}
        width={224}
        className={styles.sidebar}
        theme="light"
      >
        <div className={styles.brand}>
          <span className={styles.miniMark}>N</span>
          <span className={styles.brandText}>
            NYAR<span>ADMIN WORKSPACE</span>
          </span>
        </div>
        <Menu
          selectedKeys={[location.pathname]}
          mode="inline"
          items={[
            { ...navItems[0]!, label: <NavLink to="/">概览</NavLink> },
            ...[
              {
                label: "记忆与内容",
                paths: ["/users", "/memories", "/experiences", "/concepts", "/rules", "/diary"],
              },
              { label: "内部数据", paths: ["/archives", "/database"] },
              { label: "运行与维护", paths: ["/console", "/logs", "/audit"] },
            ].map(({ label, paths }) => ({
              type: "group" as const,
              label,
              children: navItems
                .filter((item) => paths.includes(item.key))
                .map((item) => ({
                  ...item,
                  label: <NavLink to={item.key}>{item.label}</NavLink>,
                })),
            })),
          ]}
        />
        <div className={styles.sideFoot}>
          <Tag color="green">单群机器人</Tag>
        </div>
      </Layout.Sider>
      <Layout>
        <Layout.Header className={styles.header}>
          <Typography.Text strong>
            {navItems.find((item) => item.key === location.pathname)?.label ?? "管理工作台"}
          </Typography.Text>
          <Space>
            <Tag bordered={false}>管理员</Tag>
            <Avatar size="small" src={session.user.photo || undefined}>
              {session.user.name[0]}
            </Avatar>
            <span className={styles.userName}>{session.user.name}</span>
            <Button type="text" aria-label="退出登录" icon={<LogoutOutlined />} onClick={logout} />
          </Space>
        </Layout.Header>
        <Layout.Content className={styles.content}>
          <Routes>
            <Route path="/" element={<Overview />} />
            <Route path="/users" element={<DataBrowser key="users" group="users" />} />
            <Route path="/memories" element={<DataBrowser key="memories" group="memories" />} />
            <Route path="/diary" element={<DataBrowser key="diary" group="diary" />} />
            <Route path="/knowledge" element={<DataBrowser key="knowledge" group="knowledge" />} />
            <Route
              path="/experiences"
              element={<DataBrowser key="experiences" group="experiences" />}
            />
            <Route path="/concepts" element={<DataBrowser key="concepts" group="concepts" />} />
            <Route path="/archives" element={<DataBrowser key="archives" group="archives" />} />
            <Route path="/rules" element={<DataBrowser key="rules" group="rules" />} />
            <Route path="/database" element={<DataBrowser key="database" />} />
            <Route path="/console" element={<Console />} />
            <Route path="/logs" element={<Logs />} />
            <Route path="/audit" element={<Audit />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          <footer className={styles.footer}>
            NYAR WORKSPACE · 时间默认显示为北京时间 · 所有管理操作受服务端权限保护
          </footer>
        </Layout.Content>
      </Layout>
    </Layout>
  );
}

function Root() {
  const [dark, setDark] = useState(() => localStorage.getItem("nyar-theme") === "dark");
  const { message } = AntApp.useApp();
  const session = useQuery({
    queryKey: ["session"],
    queryFn: async () => {
      try {
        const value = await api<Session>("me");
        setCsrf(value.csrf);
        return value;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
  });
  async function logout() {
    try {
      await api("logout", {});
      setCsrf("");
      queryClient.clear();
      window.location.assign("/");
    } catch (error) {
      message.error((error as Error).message);
    }
  }
  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          colorPrimary: "#47786b",
          borderRadius: 10,
          fontFamily: "'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
        },
      }}
    >
      <div className={`${styles.root} ${dark ? styles.dark : ""}`}>
        <div className={styles.themeSwitch}>
          <Switch
            checked={dark}
            checkedChildren="深色"
            unCheckedChildren="浅色"
            onChange={(value) => {
              setDark(value);
              localStorage.setItem("nyar-theme", value ? "dark" : "light");
            }}
          />
        </div>
        {session.isPending ? (
          <div className={styles.loading}>
            <Spin size="large" />
          </div>
        ) : session.isError ? (
          <Result
            status="error"
            title="连接失败"
            subTitle={session.error.message}
            extra={<Button onClick={() => session.refetch()}>重试</Button>}
          />
        ) : session.data ? (
          <Workspace session={session.data} logout={logout} />
        ) : (
          <Login />
        )}
      </div>
    </ConfigProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AntApp>
          <Root />
        </AntApp>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
);
