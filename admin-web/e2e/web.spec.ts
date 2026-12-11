import { expect, test, type Page } from "@playwright/test";

async function businessFixture(page: Page) {
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: { user: { id: "1", name: "管理员猫", role: "admin" }, csrf: "test" },
    }),
  );
  const users = [
    { uid: "101", firestore_id: "101", nickname: "同名猫", timezone: "Asia/Shanghai" },
    { uid: "1010", firestore_id: "1010", nickname: "同名猫", timezone: "Asia/Shanghai" },
  ];
  const document = {
    id: "k1",
    version: 2,
    kind: "event",
    title: "项目上线",
    summary: "管理页面上线",
    status: "active",
    participants: ["101"],
    keywords: ["管理后台"],
    evidence: [{ uid: "101", quote: "已经上线", eventId: "source1", ts: 1 }],
    progress: [{ text: "完成部署", recordedAt: 1, confidence: "fact" }],
  };
  const rows: Record<string, Record<string, unknown>[]> = {
    users,
    user_memory_records: [
      ...Array.from({ length: 26 }, (_, index) => ({
        id: `m${index}`,
        subject_uid: "101",
        content: `猫的记忆 ${index}`,
        kind: "background",
        importance: 2,
        confidence: "fact",
        status: "active",
        recorded_at: index + 1,
      })),
      { id: "other", subject_uid: "1010", content: "另一位用户的记忆", status: "active" },
    ],
    knowledge_records: [
      {
        id: "k1",
        kind: "event",
        status: "active",
        version: 2,
        document_json: JSON.stringify(document),
      },
      {
        id: "k2",
        kind: "concept",
        status: "retracted",
        version: 1,
        document_json: JSON.stringify({
          id: "k2",
          kind: "concept",
          title: "测试概念",
          scope: "测试语境",
          status: "retracted",
        }),
      },
    ],
    knowledge_revisions: [
      {
        record_id: "k1",
        version: 1,
        recorded_at: 1,
        document_json: JSON.stringify({ ...document, version: 1, summary: "原始摘要" }),
      },
    ],
    knowledge_embeddings: [{ record_id: "k1", version: 2, model_key: "test-model" }],
  };
  const columnsOf = (table: string) =>
    Object.keys(rows[table]?.[0] ?? {}).map((name) => ({
      name,
      type: "TEXT",
      pk: ["firestore_id", "id", "record_id"].includes(name) ? 1 : 0,
    }));
  const requests: URL[] = [];
  await page.route("**/api/admin/**", (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/tables"))
      return route.fulfill({
        json: Object.entries(rows).map(([name, data]) => ({
          name,
          count: data.length,
          writable: !["knowledge_revisions", "knowledge_embeddings"].includes(name),
          columns: columnsOf(name),
          foreignKeys:
            name === "user_memory_records"
              ? [{ from: "subject_uid", table: "users", to: "uid" }]
              : [],
        })),
      });
    requests.push(url);
    const table = url.searchParams.get("table")!;
    let data = rows[table] ?? [];
    for (const [param, field] of Object.entries({
      uid: table === "users" ? "uid" : "subject_uid",
      kind: "kind",
      status: "status",
      recordId: "record_id",
    })) {
      const value = url.searchParams.get(param);
      if (value) data = data.filter((row) => row[field] === value);
    }
    const search = url.searchParams.get("search");
    if (search) {
      const field = url.searchParams.get("field");
      data = data.filter((row) =>
        (field ? [row[field]] : Object.values(row)).some((value) => String(value).includes(search)),
      );
    }
    const sort = url.searchParams.get("sort");
    if (sort)
      data = [...data].sort((a, b) => {
        const left = a[sort],
          right = b[sort];
        const order =
          typeof left === "number" && typeof right === "number"
            ? left - right
            : String(left ?? "").localeCompare(String(right ?? ""));
        return url.searchParams.get("direction") === "asc" ? order : -order;
      });
    const size = Number(url.searchParams.get("size") ?? 25);
    const offset = (Number(url.searchParams.get("page") ?? 1) - 1) * size;
    return route.fulfill({
      json: {
        rows: data
          .slice(offset, offset + size)
          .map((data) => ({ data, revision: String(data.id ?? data.uid ?? data.version) })),
        total: data.length,
        columns: columnsOf(table),
        writable: true,
      },
    });
  });
  return requests;
}

test("users and memories have separate views, exact nickname filters and paginated personal memories", async ({
  page,
}) => {
  const requests = await businessFixture(page);
  await page.goto("/memories");
  await expect(page.getByRole("link", { name: "用户查看器" })).toBeVisible();
  await page.getByRole("combobox", { name: "按用户筛选记忆" }).click();
  await page.getByTitle("同名猫（101）", { exact: true }).click();
  await expect(page.getByText("共 26 条", { exact: true })).toBeVisible();
  expect(requests.some((url) => url.searchParams.get("uid") === "101")).toBe(true);
  await expect(page.getByText("另一位用户的记忆", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "查看详情" }).first().click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByText("所属用户", { exact: true })).toBeVisible();
  await detail.getByRole("button", { name: "同名猫（101）", exact: true }).click();
  await expect(page).toHaveURL(/\/users\?uid=101$/);
  const user = page.getByRole("dialog");
  await expect(user.getByRole("heading", { name: "个人记忆" })).toBeVisible();
  await expect(user.getByText("共 26 条", { exact: true })).toBeVisible();
  await user.locator(".ant-pagination-item-2").click();
  await expect(user.getByText("猫的记忆 0", { exact: true })).toBeVisible();
});

test("both relation links clear source pagination, search and sorting", async ({ page }) => {
  const requests = await businessFixture(page);
  for (const mode of ["details", "schema"]) {
    await page.goto("/database?table=user_memory_records");
    await page.getByRole("searchbox", { name: "搜索记录" }).fill("猫的记忆");
    await page.getByRole("searchbox", { name: "搜索记录" }).press("Enter");
    await page.getByRole("columnheader", { name: /content/ }).click();
    await page.locator(".ant-pagination-item-2").click();
    await expect.poll(() => requests.at(-1)?.searchParams.get("page")).toBe("2");
    if (mode === "details") {
      await page.getByRole("button", { name: "查看详情" }).first().click();
      await page.getByRole("button", { name: "查看关联 users", exact: true }).click();
    } else {
      await page.getByRole("button", { name: "users.uid", exact: true }).click();
    }
    await expect.poll(() => requests.at(-1)?.searchParams.get("table")).toBe("users");
    const query = requests.at(-1)!.searchParams;
    expect(query.get("page")).toBe("1");
    expect(query.get("sort")).toBe("");
    expect(query.get("direction")).toBe("desc");
    expect(query.get("search")).toBe(mode === "details" ? "101" : "");
    await expect(page.locator(".ant-table-tbody").getByText("同名猫", { exact: true })).toHaveCount(
      2,
    );
  }
});

test("business columns sort on the server and memories default to newest first", async ({
  page,
}) => {
  const requests = await businessFixture(page);
  await page.goto("/memories?uid=101");
  const memoryQuery = () =>
    requests.filter((url) => url.searchParams.get("table") === "user_memory_records").at(-1)
      ?.searchParams;
  await expect.poll(() => memoryQuery()?.get("sort")).toBe("recorded_at");
  expect(memoryQuery()?.get("direction")).toBe("desc");
  await expect(page.locator(".ant-table-tbody tr[data-row-key]").first()).toContainText(
    "猫的记忆 25",
  );
  await page.locator(".ant-pagination-item-2").click();
  await expect.poll(() => memoryQuery()?.get("page")).toBe("2");
  await page.getByRole("columnheader", { name: /重要程度/ }).click();
  await expect.poll(() => memoryQuery()?.get("sort")).toBe("importance");
  expect(memoryQuery()?.get("direction")).toBe("asc");
  expect(memoryQuery()?.get("page")).toBe("1");
  await page.getByRole("columnheader", { name: /重要程度/ }).click();
  await expect.poll(() => memoryQuery()?.get("direction")).toBe("desc");
  await page.getByRole("columnheader", { name: /重要程度/ }).click();
  await expect.poll(() => memoryQuery()?.get("sort")).toBe("recorded_at");
  expect(memoryQuery()?.get("direction")).toBe("desc");
  await page.goto("/users");
  await page.getByRole("columnheader", { name: /昵称/ }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get("sort")).toBe("nickname");
  await page.goto("/knowledge");
  await page.getByRole("columnheader", { name: /版本/ }).click();
  await expect.poll(() => requests.at(-1)?.searchParams.get("sort")).toBe("version");
  // Derived JSON fields have no matching SQL column and must not offer fake sorting.
  await expect(page.getByRole("columnheader", { name: "标题", exact: true })).not.toHaveAttribute(
    "tabindex",
    "0",
  );
});

test("knowledge combines records with readable details, revisions and index status", async ({
  page,
}) => {
  const requests = await businessFixture(page);
  await page.goto("/knowledge?table=knowledge_revisions");
  await expect(page.getByText("项目上线", { exact: true })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "数据表" })).toHaveCount(0);
  await page.getByRole("combobox", { name: "知识类型" }).click();
  await page
    .locator(".ant-select-item-option")
    .filter({ hasText: /^事件$/u })
    .click();
  await expect(page.getByText("测试概念", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "查看详情" }).first().click();
  const detail = page.getByRole("dialog");
  await expect(detail.getByText("已经上线", { exact: true })).toBeVisible();
  await expect(detail.getByText("完成部署", { exact: true })).toBeVisible();
  await expect(detail.getByText("索引版本一致", { exact: true })).toBeVisible();
  await detail.getByRole("button", { name: /展开|Expand/ }).click();
  await expect(detail.getByText("原始摘要", { exact: true })).toBeVisible();
  await expect(detail.getByText("document_json", { exact: true })).toHaveCount(0);
  expect(requests.some((url) => url.searchParams.get("recordId") === "k1")).toBe(true);
});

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
      .getByRole("button")
      .click();
  const cancel = () => page.getByRole("button", { name: /^取\s*消$/u }).click();
  await openTask("日记预览");
  expect(submitted).toBeUndefined();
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
  await page.getByRole("button", { name: "确认补生成并发布" }).click();
  await expect.poll(() => submitted?.date).toBe("2026-12-02");
});

test("each console action explains its effect and opening or cancelling never executes it", async ({
  page,
}) => {
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: { user: { id: "1", name: "管理员猫", role: "admin" }, csrf: "test" },
    }),
  );
  let submissions = 0;
  await page.route("**/api/admin/**", (route) => {
    if (route.request().method() === "POST") submissions++;
    return route.fulfill({ json: [] });
  });
  await page.goto("/console");
  for (const [open, execute] of [
    ["设置主动暂停", "确认暂停主动发言"],
    ["设置主动恢复", "确认恢复主动发言"],
    ["配置日记预览", "生成日记预览"],
    ["配置日记补发", "确认补生成并发布"],
    ["选择词云日期", "生成词云预览"],
    ["查看备份说明", "创建并私信备份"],
    ["配置语音预听", "合成预听音频"],
    ["查看索引任务", "处理一批知识索引"],
    ["查看重置范围", "确认清空会话上下文"],
    ["查看诊断说明", "执行只读诊断"],
  ]) {
    await page.getByRole("button", { name: open, exact: true }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/当前仅在查看操作说明，尚未执行/)).toBeVisible();
    await expect(dialog.getByRole("button", { name: execute, exact: true })).toBeDisabled();
    await dialog.getByRole("button", { name: /^取\s*消$/u }).click();
  }
  expect(submissions).toBe(0);
  await expect(page.getByRole("button", { name: "打开操作" })).toHaveCount(0);
});

test("log navigation supports filtering, diagnostic details and refresh controls", async ({
  page,
}) => {
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: { user: { id: "1", name: "管理员猫", role: "admin" }, csrf: "test" },
    }),
  );
  let calls = 0;
  await page.route("**/api/admin/logs", (route) => {
    calls++;
    return route.fulfill({
      json: [
        { seq: 1, time: 1, level: 30, message: "正常启动" },
        {
          seq: 2,
          time: 2,
          level: 40,
          message: "compaction knowledge update rejected by validation or budget",
          details: {
            oldCursorTs: 1,
            newCursorTs: 2,
            attempted: 2,
            accepted: 1,
            rejected: [
              {
                draftIndex: 1,
                kind: "event",
                title: "测试上学事件",
                id: null,
                version: null,
                evidenceEventIds: ["source-event-1"],
                reason: "主体或参与者缺少直接来源",
              },
            ],
          },
        },
      ],
    });
  });
  await page.goto("/logs");
  await expect(page.getByRole("link", { name: "运行日志", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "运行日志", exact: true })).toBeVisible();
  await expect(page.getByText("正常启动", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /Expand row|展开行/ }).click();
  await expect(page.getByText("测试上学事件", { exact: true })).toBeVisible();
  await expect(page.getByText("主体或参与者缺少直接来源", { exact: true })).toBeVisible();
  await expect(page.getByText("证据事件 ID", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "搜索日志" }).fill("缺少直接来源");
  await expect(page.getByText("正常启动", { exact: true })).toHaveCount(0);
  await expect(page.getByText("测试上学事件", { exact: true })).toBeVisible();
  await page.getByRole("textbox", { name: "搜索日志" }).fill("");
  await page.getByRole("combobox", { name: "日志级别" }).click();
  await page.getByTitle("INFO", { exact: true }).click();
  await expect(page.getByText("正常启动", { exact: true })).toBeVisible();
  await expect(page.getByText(/compaction knowledge update rejected/)).toHaveCount(0);
  await page.getByRole("button", { name: "暂停刷新" }).click();
  await expect(page.getByText("已暂停自动刷新", { exact: true })).toBeVisible();
  const before = calls;
  await page.getByRole("button", { name: "立即刷新" }).click();
  await expect.poll(() => calls).toBeGreaterThan(before);
  await page.getByRole("button", { name: "继续刷新" }).click();
  await expect(page.getByText("自动刷新中", { exact: true })).toBeVisible();
});

test("log view shows read failures and empty results", async ({ page }) => {
  await page.route("**/api/me", (route) =>
    route.fulfill({
      json: { user: { id: "1", name: "管理员猫", role: "admin" }, csrf: "test" },
    }),
  );
  let failed = true;
  await page.route("**/api/admin/logs", (route) =>
    route.fulfill(failed ? { status: 503, json: { error: "机器人暂不可用" } } : { json: [] }),
  );
  await page.goto("/logs");
  await expect(page.getByText("机器人暂不可用", { exact: true })).toBeVisible();
  failed = false;
  await page.getByRole("button", { name: "立即刷新" }).click();
  await expect(page.getByText("机器人暂不可用", { exact: true })).toHaveCount(0);
  await expect(page.getByText("暂无符合条件的日志", { exact: true })).toBeVisible();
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
  await page.goto("/logs");
  await expect(page.getByText("用户功能建设中，敬请期待。")).toBeVisible();
  await expect(page.getByRole("link", { name: "运行日志" })).toHaveCount(0);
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
  await page.getByRole("link", { name: "用户查看器" }).click();
  await expect(page.getByText("测试猫", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "功能控制台" }).click();
  await page.getByRole("button", { name: "设置主动暂停" }).click();
  await expect(page.getByRole("button", { name: "确认暂停主动发言" })).toBeDisabled();
  await page.getByRole("textbox", { name: "任务确认" }).fill("确认");
  await expect(page.getByRole("button", { name: "确认暂停主动发言" })).toBeEnabled();
  await page.getByRole("button", { name: /^取\s*消$/u }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("heading", { name: "功能控制台" })).toBeVisible();
  await expect(page.getByRole("button", { name: "设置主动暂停" })).toBeVisible();
});
