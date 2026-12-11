import { expect, test } from "@playwright/test";

test("task dates reset between dialogs and submission uses the visible date", async ({ page }) => {
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        user: { id: "1", name: "管理员猫", role: "admin", username: "", photo: "" },
        csrf: "test",
      },
    }),
  );
  let submitted: Record<string, unknown> | undefined;
  await page.route("**/api/admin/**", (route) => {
    if (route.request().method() === "POST") {
      submitted = route.request().postDataJSON();
      return route.fulfill({ json: { id: "test-job" } });
    }
    return route.fulfill({ json: [] });
  });
  await page.goto("/console");
  const openTask = (name: string) =>
    page
      .locator(".ant-card")
      .filter({ has: page.getByText(name, { exact: true }) })
      .getByRole("button", { name: "打开操作" })
      .click();
  const cancel = () => page.getByRole("button", { name: /^取\s*消$/u }).click();
  await openTask("日记预览");
  await page.getByRole("textbox", { name: "任务日期" }).fill("2026-12-01");
  await page.getByRole("textbox", { name: "任务日期" }).press("Enter");
  await cancel();
  await openTask("运行诊断");
  await cancel();
  await openTask("补生成 / 补发日记");
  await expect(page.getByRole("textbox", { name: "任务日期" })).toHaveValue("");
  await page.getByRole("textbox", { name: "任务日期" }).fill("2026-12-02");
  await page.getByRole("textbox", { name: "任务日期" }).press("Enter");
  await page.getByRole("textbox", { name: "任务确认" }).fill("确认");
  await page.getByRole("button", { name: "提交任务" }).click();
  await expect.poll(() => submitted?.date).toBe("2026-12-02");
});

test("login page loads the actual legacy widget without unsafe-eval", async ({ page }) => {
  await page.route("https://telegram.org/js/telegram-widget.js?22", (route) =>
    route.fulfill({
      contentType: "application/javascript",
      body: "document.currentScript.setAttribute('data-loaded', 'true')",
    }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "你好，这里是 Nyar" })).toBeVisible();
  await expect(page.locator("script[data-telegram-login]")).toHaveAttribute(
    "data-auth-url",
    /\/api\/telegram\/callback\?state=/u,
  );
  await expect(page.getByText("所有用户均可登录")).toBeVisible();
});

test("ordinary users see a placeholder and no management data is fetched", async ({ page }) => {
  let adminCalls = 0;
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        user: { id: "2", name: "普通猫", role: "user", username: "", photo: "" },
        csrf: "test",
      },
    }),
  );
  await page.route("**/api/admin/**", (route) => {
    adminCalls++;
    return route.fulfill({ status: 403, json: {} });
  });
  await page.goto("/database");
  await expect(page.getByText("用户功能建设中，敬请期待。")).toBeVisible();
  await expect(page.getByRole("link", { name: "数据库浏览器" })).toHaveCount(0);
  expect(adminCalls).toBe(0);
});

test("admin overview, table browser and task confirmation render at desktop and mobile sizes", async ({
  page,
}) => {
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: {
        user: { id: "1", name: "管理员猫", role: "admin", username: "", photo: "" },
        csrf: "test",
      },
    }),
  );
  await page.route("**/api/admin/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const data = path.endsWith("/status")
      ? {
          version: "test",
          uptime: 3600,
          memory: 64000000,
          time: Date.now(),
          runtime: { running: false, dirty: false, debouncing: false, quietRemainingMs: 0 },
          proactive: {},
          proactivePaused: false,
          taskRunning: false,
          metrics: [],
        }
      : path.endsWith("/tables")
        ? [
            {
              name: "users",
              count: 1,
              writable: true,
              columns: [
                { name: "firestore_id", type: "TEXT", pk: 1 },
                { name: "nickname", type: "TEXT", pk: 0 },
              ],
              foreignKeys: [],
            },
          ]
        : path.endsWith("/browse")
          ? {
              columns: [{ name: "nickname", type: "TEXT", pk: 0 }],
              rows: [{ data: { firestore_id: "1", nickname: "测试猫" }, revision: "test" }],
              total: 1,
              writable: true,
            }
          : [];
    return route.fulfill({ json: data });
  });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "猫猫的运行日常" })).toBeVisible();
  await page.getByRole("link", { name: "用户与记忆" }).click();
  await expect(page.getByText("测试猫", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "功能控制台" }).click();
  await page.getByRole("button", { name: "打开操作" }).first().click();
  await expect(page.getByRole("button", { name: "提交任务" })).toBeDisabled();
  await page.getByRole("textbox", { name: "任务确认" }).fill("确认");
  await expect(page.getByRole("button", { name: "提交任务" })).toBeEnabled();
  await page.getByRole("button", { name: /^取\s*消$/u }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { name: "功能控制台" })).toBeVisible();
  await expect(page.getByRole("button", { name: "打开操作" }).first()).toBeVisible();
});
