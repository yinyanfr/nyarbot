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
    category: "roleplay",
    lifecycle: "completed",
    validity: "valid",
    currentState: "部署完成，保留这段经历",
    retentionReason: "后续讨论管理后台时需要接续已经完成的部署经历",
    startedAt: 1764547200000,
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
        expires_at: 1893456000000,
      })),
      { id: "other", subject_uid: "1010", content: "另一位用户的记忆", status: "active" },
    ],
    // Schema discovery returns these v8 internal tables before the projection.
    bot_experience_evidence: [
      { id: "ev1", experience_id: "k1", quote: "经历来源原话", actor_uid: "101" },
    ],
    bot_experiences: [{ id: "k1", title: "结构化经历标题", lifecycle: "ongoing" }],
    group_concepts: [{ id: "c1", name: "结构化概念", definition: "概念定义" }],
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
          summary: "只适用于测试的概念定义",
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
    diary: [{ date: "2026-12-12", generated_diary: "今天的日记正文" }],
    diary_publications: [
      { date: "2026-12-12", destination: "channel", detail: "message-123" },
      { date: "2026-12-12", destination: "github", detail: "commit-abc" },
    ],
    diary_observations: [
      { event: "观察到大家上线", subject_uid: "101", recorded_at: "2026-12-12T00:00:00Z" },
    ],
    bot_rules: [
      {
        id: "rule1",
        content: "不要催大家睡觉",
        status: "active",
        setting_key: "sleep.reminder",
        operation: "supplement",
        created_at: 1797033600000,
      },
    ],
    knowledge_legacy_archive: [
      {
        id: "legacy1",
        version: 1,
        document_json: JSON.stringify(document),
        revisions_json: JSON.stringify([{ ...document, version: 1 }]),
        destination: "setting_review",
        target_id: null,
        reason: "历史要求需要重新审核，不能自动生效",
        migrated_at: 1,
      },
    ],
    runtime_events: [{ id: "e1", text: "运行事件正文", uid: "101", ts: 1 }],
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
          writable: [
            "users",
            "user_memory_records",
            "knowledge_records",
            "bot_rules",
            "diary",
            "diary_observations",
          ].includes(name),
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
    for (const field of ["lifecycle", "validity", "destination"]) {
      const value = url.searchParams.get(field);
      if (value)
        data = data.filter(
          (row) => (row[field] ?? JSON.parse(String(row.document_json ?? "{}"))[field]) === value,
        );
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
        rows: data.slice(offset, offset + size).map((data) => ({
          data,
          revision: String(
            data.id ?? data.uid ?? data.version ?? `${data.date}:${data.destination}`,
          ),
        })),
        total: data.length,
        columns: columnsOf(table),
        writable: [
          "users",
          "user_memory_records",
          "knowledge_records",
          "bot_rules",
          "diary",
          "diary_observations",
        ].includes(table),
      },
    });
  });
  return requests;
}

for (const mobile of [false, true]) {
  test(`data display defaults and cards work on ${mobile ? "mobile" : "desktop"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: mobile ? 390 : 1280, height: 844 });
    const requests = await businessFixture(page);
    await page.goto("/memories?uid=101");
    const simple = page.getByRole("radio", { name: "简单显示", exact: true });
    const normal = page.getByRole("radio", { name: "正常显示", exact: true });
    await expect(mobile ? simple : normal).toBeChecked();
    if (mobile) {
      const label = page.locator(".ant-segmented-item-label").filter({ hasText: "简单显示" });
      await expect(label.locator("svg")).toBeVisible();
      expect(await label.boundingBox()).toMatchObject({ width: expect.any(Number) });
      expect((await label.boundingBox())!.width).toBeLessThan(80);
    } else await simple.locator("..").click();
    const cards = page.getByRole("list", { name: "简单数据列表" });
    await expect(cards.getByRole("listitem")).toHaveCount(25);
    await expect(cards.getByRole("listitem").first()).toContainText("猫的记忆 25");
    await expect(cards.getByRole("listitem").first()).toContainText("同名猫（101）");
    await expect(cards.getByRole("listitem").first()).toContainText("有效时间：");
    await expect(cards.getByRole("listitem").first()).toContainText("2030");
    if (mobile) {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        390,
      );
    }
    await page.locator(".ant-pagination-item-2").click();
    await expect(cards.getByRole("listitem")).toHaveCount(1);
    await normal.locator("..").click();
    await expect(page.getByRole("table")).toContainText("猫的记忆 0");
    await simple.locator("..").click();
    await expect(cards.getByRole("listitem")).toHaveCount(1);
    await page.getByRole("combobox", { name: "简单显示排序方向" }).click();
    await page.getByTitle("升序", { exact: true }).click();
    await expect
      .poll(() =>
        requests
          .filter((url) => url.searchParams.get("table") === "user_memory_records")
          .at(-1)
          ?.searchParams.get("direction"),
      )
      .toBe("asc");
    await expect(cards.getByRole("listitem").first()).toContainText("猫的记忆 0");
    await cards.getByRole("button", { name: "查看详情" }).first().click();
    await expect(page.getByRole("dialog")).toContainText("内容");
    for (const [path, content] of [
      ["/users", "同名猫"],
      ["/knowledge", "管理页面上线"],
      ["/diary", "今天的日记正文"],
      ["/rules", "不要催大家睡觉"],
      ["/database?table=runtime_events", "运行事件正文"],
      ["/database?table=diary_observations", "观察到大家上线"],
    ]) {
      await page.goto(path);
      if (!mobile)
        await page.getByRole("radio", { name: "简单显示", exact: true }).locator("..").click();
      await expect(cards).toContainText(content);
      await expect(cards.getByRole("button", { name: "查看详情" }).first()).toBeVisible();
    }
  });
}

test("mobile task, audit and log collections support simple cards and normal tables", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await businessFixture(page);
  await page.route("**/api/admin/jobs", (route) =>
    route.fulfill({
      json: [
        {
          id: "job1",
          action: "pause",
          status: "success",
          ts: 1,
          result: JSON.stringify({ paused: true }),
        },
      ],
    }),
  );
  await page.route("**/api/admin/job?*", (route) => route.fulfill({ json: null }));
  await page.route("**/api/admin/audit", (route) =>
    route.fulfill({
      json: [{ id: 1, action: "update", target: "users", actor: "101", ts: 1, result: "success" }],
    }),
  );
  await page.route("**/api/admin/logs", (route) =>
    route.fulfill({
      json: [{ seq: 1, message: "语音跳过", time: 1, level: 30, details: { reason: "busy" } }],
    }),
  );
  for (const [path, content] of [
    ["/console", "暂停主动发言"],
    ["/audit", "update"],
    ["/logs", "语音跳过"],
  ]) {
    await page.goto(path);
    const cards = page.getByRole("list", { name: "简单数据列表" });
    await expect(cards).toContainText(content);
    await expect(page.getByRole("radio", { name: "简单显示", exact: true })).toBeChecked();
    if (path === "/console") {
      await cards.getByRole("button", { name: "查看结果" }).click();
      await expect(page.getByRole("dialog")).toContainText("主动发言已暂停");
      await page
        .getByRole("button", { name: /^关\s*闭$/u })
        .last()
        .click();
    }
    if (path === "/logs") {
      await cards.getByText("查看诊断", { exact: true }).click();
      await expect(cards).toContainText("busy");
    }
    await page.getByRole("radio", { name: "正常显示", exact: true }).locator("..").click();
    await expect(page.getByRole("table")).toContainText(content);
  }
});

test("client-paginated collections keep the current page in both display directions", async ({
  page,
}) => {
  await businessFixture(page);
  await page.route("**/api/admin/logs", (route) =>
    route.fulfill({
      json: Array.from({ length: 61 }, (_, index) => ({
        seq: index,
        time: index + 1,
        level: 30,
        message: `log-${index}`,
      })),
    }),
  );
  await page.route("**/api/admin/jobs", (route) =>
    route.fulfill({
      json: Array.from({ length: 19 }, (_, index) => ({
        id: `job-${index}`,
        action: `task-${index}`,
        status: "success",
        ts: index + 1,
      })),
    }),
  );
  await page.route("**/api/admin/audit", (route) =>
    route.fulfill({
      json: Array.from({ length: 31 }, (_, index) => ({
        id: index,
        action: `audit-${index}`,
        actor: "101",
        target: "users",
        result: "success",
        ts: index + 1,
      })),
    }),
  );
  for (const [path, second, third] of [
    ["/logs", "log-40", "log-20"],
    ["/console", "task-6", "task-12"],
    ["/audit", "audit-10", "audit-20"],
  ]) {
    await page.goto(path);
    await expect(page.getByRole("table")).toBeVisible();
    await page.locator(".ant-pagination-item-2").click();
    await expect(page.getByRole("table").getByText(second, { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "简单显示", exact: true }).locator("..").click();
    const cards = page.getByRole("list", { name: "简单数据列表" });
    await expect(page.locator(".ant-pagination-item-active")).toHaveText("2");
    await expect(cards.getByText(second, { exact: true })).toBeVisible();
    await page.locator(".ant-pagination-item-3").click();
    await expect(cards.getByText(third, { exact: true })).toBeVisible();
    await page.getByRole("radio", { name: "正常显示", exact: true }).locator("..").click();
    await expect(page.locator(".ant-pagination-item-active")).toHaveText("3");
    await expect(page.getByRole("table").getByText(third, { exact: true })).toBeVisible();
  }
});

test("publication cards distinguish destinations and delivery results on desktop and mobile", async ({
  page,
}) => {
  await businessFixture(page);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/diary?table=diary_publications");
    if (width >= 768)
      await page.getByRole("radio", { name: "简单显示", exact: true }).locator("..").click();
    const cards = page.getByRole("list", { name: "简单数据列表" }).getByRole("listitem");
    await expect(cards).toHaveCount(2);
    const channel = cards.filter({ hasText: "channel" });
    await expect(channel).toContainText("2026-12-12");
    await expect(channel).toContainText("发布目的地：channel");
    await expect(channel).toContainText("交付结果：message-123");
    const github = cards.filter({ hasText: "github" });
    await expect(github).toContainText("2026-12-12");
    await expect(github).toContainText("交付结果：commit-abc");
  }
});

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

test("knowledge business view never selects v8 internal tables", async ({ page }) => {
  const requests = await businessFixture(page);
  for (const path of ["/knowledge", "/knowledge?table=bot_experience_evidence"]) {
    await page.goto(path);
    await expect(page.getByText("项目上线", { exact: true })).toBeVisible();
    await expect(page.getByText("管理页面上线", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "编辑记录" }).first()).toBeVisible();
    await expect(page.getByText("经历来源原话", { exact: true })).toHaveCount(0);
    await page.getByText("简单显示", { exact: true }).click();
    await expect(page.getByText("项目上线", { exact: true })).toBeVisible();
    await page.getByText("正常显示", { exact: true }).click();
  }
  expect(
    requests
      .filter((url) => url.pathname.endsWith("/browse"))
      .every((url) => ["users", "knowledge_records"].includes(url.searchParams.get("table") ?? "")),
  ).toBe(true);
  await page.goto("/database?table=bot_experience_evidence");
  await expect(page.getByText("经历来源原话", { exact: true })).toBeVisible();
});

for (const mobile of [false, true]) {
  test(`v8 categories separate experiences, concepts, settings and archives on ${mobile ? "mobile" : "desktop"}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: mobile ? 390 : 1280, height: 900 });
    const requests = await businessFixture(page);
    await page.goto("/experiences?table=bot_experience_evidence&kind=concept");
    const collection = mobile
      ? page.getByRole("list", { name: "简单数据列表" })
      : page.getByRole("table");
    await expect(collection).toContainText("部署完成，保留这段经历");
    await expect(collection).toContainText("已完成（保留历史）");
    await expect(collection).toContainText("有效");
    await expect(collection).not.toContainText("已失效");
    expect(requests.at(-1)?.searchParams.get("kind")).toBe("event");
    await page.getByRole("combobox", { name: "经历生命周期" }).click();
    await page
      .locator(".ant-select-item-option")
      .filter({ hasText: /^进行中$/u })
      .click();
    await expect(collection).not.toContainText("项目上线");
    expect(requests.at(-1)?.searchParams.get("lifecycle")).toBe("ongoing");
    await page.goto("/experiences");
    await page.getByRole("button", { name: "查看详情" }).first().click();
    const details = page.getByRole("dialog");
    await expect(details.getByRole("link", { name: "关键阶段" })).toHaveAttribute(
      "href",
      /bot_experience_updates/,
    );
    await expect(details.getByRole("link", { name: "来源快照" })).toHaveAttribute(
      "href",
      /bot_experience_evidence/,
    );
    await page.goto("/concepts?kind=event");
    await expect(collection).toContainText("测试概念");
    await expect(collection).toContainText("测试语境");
    await expect(collection).not.toContainText("项目上线");
    expect(requests.at(-1)?.searchParams.get("kind")).toBe("concept");
    await page.goto("/rules");
    await expect(collection).toContainText("sleep.reminder");
    await expect(collection).toContainText("补充");
    await expect(collection).toContainText("2026");
    if (!mobile) {
      await page.getByRole("columnheader", { name: "创建时间", exact: true }).click();
      await expect.poll(() => requests.at(-1)?.searchParams.get("sort")).toBe("created_at");
    }
    await page.goto("/archives?destination=setting_review");
    await expect(collection).toContainText("设定待审核（未生效）");
    await expect(page.getByRole("button", { name: "编辑记录" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "新增", exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "查看详情" }).first().click();
    await expect(page.getByRole("dialog")).toContainText("迁移前原文");
    await expect(page.getByRole("button", { name: "批准规则" })).toHaveCount(0);
    await page.goto("/database?table=bot_experience_evidence");
    await page.getByRole("combobox", { name: "数据表" }).fill("经历");
    await expect(page.getByText("自身经历与群内概念（结构化只读）", { exact: true })).toBeVisible();
    await page.getByRole("combobox", { name: "数据表" }).fill("投影");
    await expect(page.getByText("检索与修订（投影非独立记忆）", { exact: true })).toBeVisible();
  });
}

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
