import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { course, cases, reference, sidebar } from "../src/course.mjs";
import versions from "../versions.json" with { type: "json" };

const root = new URL("../", import.meta.url);
const slugs = [...course, ...cases, reference].flatMap((group) => group.items);
const html = (slug) => readFile(new URL(`dist/${slug ? `${slug}/` : ""}index.html`, root), "utf8");

test("every article belongs to exactly one group, with no handwritten chapter sequence", async () => {
  assert.equal(new Set(slugs).size, slugs.length);
  const files = (await readdir(new URL("src/content/docs/", root))).filter((file) =>
    /\.mdx?$/u.test(file),
  );
  assert.deepEqual(
    files.map((file) => file.replace(/\.mdx?$/u, "")).sort(),
    ["index", ...slugs].sort(),
  );
  for (const file of files) {
    const content = await readFile(new URL(`src/content/docs/${file}`, root), "utf8");
    assert.match(content, /^title: .+$/mu, file);
    assert.doesNotMatch(content, /^title: (?:\d+\s*·|课前\s*·|延伸\s*·)/mu, file);
    assert.doesNotMatch(content, /下一章[：:]/u, file);
  }
  assert.deepEqual(
    sidebar.slice(1).flatMap((group) => group.items),
    slugs,
  );
});

test("homepage has a small start path and every existing article still builds", async () => {
  const home = await html("");
  const destinations = [...home.matchAll(/href="([^"#]+)"/gu)].map(
    ([, href]) => new URL(href, "https://course.invalid/nyarbot/").pathname,
  );
  for (const target of ["curriculum", "practice", "independent-capstone"])
    assert.ok(destinations.includes(`/nyarbot/${target}/`));
  for (const slug of slugs) assert.match(await html(slug), /<h1\b/u, `文章未生成：${slug}`);
  assert.ok((await html("source-map")).includes('id="从当前源码开始"'));
});

test("course references current main sources and runnable test selectors, not historical releases", async () => {
  for (const slug of ["index", ...slugs]) {
    const content = await readFile(
      new URL(`src/content/docs/${slug}.${slug === "index" ? "mdx" : "md"}`, root),
      "utf8",
    );
    assert.doesNotMatch(content, /git switch --detach|checkout `v\d|固定旧快照/u, slug);
    for (const [url] of content.matchAll(
      /https:\/\/github\.com\/yinyanfr\/nyarbot\/(?:blob|tree)\/[^\s)]+/gu,
    )) {
      const match = new URL(url).pathname.match(
        /^\/yinyanfr\/nyarbot\/(blob|tree)\/([^/]+)(?:\/(.*))?$/u,
      );
      assert.equal(match?.[2], "main", `${slug}: ${url}`);
      assert.equal(new URL(url).hash, "", `用名称定位，不固定漂移行号：${url}`);
      const path = match?.[3];
      if (path) {
        assert.doesNotMatch(path, /^docs\/release-/u, `教学不依赖历史发布步骤：${url}`);
        await access(new URL(`../${path}`, root));
      }
    }
  }
  const sourceMap = await readFile(new URL("src/content/docs/source-map.md", root), "utf8");
  const selectors = [...sourceMap.matchAll(/`([^`]+)`\s*\|\s*`(dist\/[^`]+\.js)`/gu)];
  assert.ok(selectors.length >= 10);
  for (const [, pattern, compiledPath] of selectors) {
    const sourcePath = compiledPath.replace(/^dist\//u, "src/").replace(/\.js$/u, ".ts");
    const source = await readFile(new URL(`../${sourcePath}`, root), "utf8");
    assert.ok(source.includes(pattern), `${sourcePath} 中找不到教学测试：${pattern}`);
  }
});

test("built previous and next links follow the shared course, including new topics", async () => {
  const sequence = ["", ...slugs];
  for (const [index, slug] of sequence.entries()) {
    // Splash 首页没有分页；其他文章的前后页必须与侧栏完全一致。
    if (!slug) continue;
    const page = await html(slug);
    const links = [...page.matchAll(/<a\b[^>]*>/gu)].map(([tag]) => ({
      rel: tag.match(/\brel="([^"]+)"/u)?.[1],
      href: tag.match(/\bhref="([^"]+)"/u)?.[1],
    }));
    for (const [rel, target] of [
      ["prev", sequence[index - 1]],
      ["next", sequence[index + 1]],
    ]) {
      const link = links.find((entry) => entry.rel === rel);
      if (target === undefined) assert.equal(link, undefined, `${slug}: ${rel}`);
      else assert.equal(link?.href, `/nyarbot/${target ? `${target}/` : ""}`, `${slug}: ${rel}`);
    }
  }
});

test("linear prerequisites and distinct application, model and production evidence are visible", async () => {
  const home = await html("");
  for (const text of [
    "小猫咪也能学会的AI应用工程",
    "独立结课教程",
    "离线通过不代表真实模型或媒体效果达标",
    "无需模型密钥",
  ])
    assert.ok(home.includes(text));
  const primary = course.flatMap((group) => group.items);
  for (const [before, after] of [
    ["ai-basics", "model-call"],
    ["conversation", "tool-calling"],
    ["memory-lifecycle", "retrieval"],
    ["retrieval", "evaluation"],
    ["evaluation", "model-selection"],
    ["evaluation", "adaptation"],
    ["adaptation", "subagents"],
    ["execution-safety", "approval-recovery"],
  ])
    assert.ok(primary.indexOf(before) < primary.indexOf(after), `${before} 应先于 ${after}`);
  assert.equal(primary.at(-1), "independent-capstone");
  const project = cases.flatMap((group) => group.items);
  assert.ok(project.includes("message-to-reply") && project.includes("capstone"));
  assert.ok(!primary.some((slug) => project.includes(slug)));
  const practice = await html("practice");
  assert.ok(practice.includes("发布始终是模拟"));
  const curriculum = await html("curriculum");
  for (const topic of ["微调", "LoRA", "Evaluation", "量化", "结构化输出", "前置", "验收"])
    assert.ok(curriculum.includes(topic), `能力地图缺少：${topic}`);
});

test("all reader-facing content uses finished textbook language rather than construction status", async () => {
  const unfinished =
    /本批(?:示例|课程|新增|没有|内容|实现)|本轮没有执行|本次实现|尚未提供|待补齐|尚待补齐|本课程尚未完成|完整主课尚未|课程正在.{0,20}重构|(?:课程|教材|主课).{0,15}(?:尚未完成|仍待|待补写)|完整应用与真实效果未验收/u;
  const files = [
    ...["index", ...slugs].map(
      (slug) => `src/content/docs/${slug}.${slug === "index" ? "mdx" : "md"}`,
    ),
    "README.md",
  ];
  for (const file of files) {
    const source = await readFile(new URL(file, root), "utf8");
    assert.doesNotMatch(source, unfinished, file);
  }
});

test("reference inventories examples and every documented learning command exists", async () => {
  const pkg = JSON.parse(await readFile(new URL("package.json", root), "utf8"));
  const practice = await readFile(new URL("src/content/docs/example-reference.md", root), "utf8");
  const listedFiles = [...practice.matchAll(/^\|\s*`([^`]+\.mjs)`/gmu)]
    .map((match) => match[1])
    .sort();
  const files = (await readdir(new URL("examples/assistant/", root)))
    .filter((file) => file.endsWith(".mjs"))
    .sort();
  assert.deepEqual(listedFiles, files);
  const commands = Object.keys(pkg.scripts)
    .filter((name) => name.startsWith("learn:"))
    .sort();
  const documented = new Set(
    [...practice.matchAll(/\b(learn:[a-z-]+)\b/gu)].map((match) => match[1]),
  );
  assert.deepEqual([...documented].sort(), commands);
  for (const slug of ["index", ...slugs]) {
    const source = await readFile(
      new URL(`src/content/docs/${slug}.${slug === "index" ? "mdx" : "md"}`, root),
      "utf8",
    );
    for (const [, command] of source.matchAll(/\bnpm run (learn:[a-z-]+)/gu)) {
      assert.ok(pkg.scripts[command], `${slug}: 不存在的命令 ${command}`);
    }
  }
});

test("capability map links to every primary lesson", async () => {
  const source = await readFile(new URL("src/content/docs/curriculum.md", root), "utf8");
  for (const slug of course.flatMap((group) => group.items)) {
    if (slug === "curriculum") continue;
    assert.ok(source.includes(`../${slug}/`), `能力地图缺少主课入口：${slug}`);
  }
});

test("every built internal article link and fragment points to an existing destination", async () => {
  const pages = new Map();
  for (const slug of ["", ...slugs]) {
    const path = `/nyarbot/${slug ? `${slug}/` : ""}`;
    const body = await html(slug);
    pages.set(path, {
      body,
      ids: new Set([...body.matchAll(/\bid="([^"]+)"/gu)].map((match) => match[1])),
    });
  }
  // 版本切换是有效站内导航，原版路由由固定快照提供。
  for (const slug of versions.legacy.pages) {
    const path = `${versions.legacy.base}${slug ? `${slug}/` : ""}`;
    const body = await html(`v1${slug ? `/${slug}` : ""}`);
    pages.set(path, {
      body,
      ids: new Set([...body.matchAll(/\bid="([^"]+)"/gu)].map((match) => match[1])),
    });
  }
  for (const [path, { body }] of pages) {
    for (const [, href] of body.matchAll(/<a\b[^>]*\bhref="([^"]+)"/gu)) {
      const target = new URL(href, `https://course.invalid${path}`);
      if (target.origin !== "https://course.invalid") continue;
      const destination = pages.get(decodeURIComponent(target.pathname));
      assert.ok(destination, `${path}: 站内链接不存在 ${href}`);
      if (target.hash) {
        const fragment = decodeURIComponent(target.hash.slice(1));
        assert.ok(destination.ids.has(fragment), `${path}: 锚点不存在 ${href}`);
      }
    }
  }
});

test("knowledge lessons distinguish data lifecycle, input budgets and actual model evaluation", async () => {
  for (const [slug, required] of [
    ["memory-lifecycle", ["learn:memory", "SQLite", "修订", "归属", "隐私"]],
    ["context-management", ["learn:context", "token", "摘要", "KV", "includedEvidence"]],
    ["embeddings", ["learn:embeddings", "手工", "余弦", "COURSE_EMBEDDING_MODEL", "零向量"]],
    ["retrieval", ["learn:retrieval", "RRF", "Top-K", "重排", "评估"]],
  ]) {
    const page = await html(slug);
    for (const text of required) assert.ok(page.includes(text), `${slug} 缺少：${text}`);
  }
});

test("v8 case studies cover separate experience storage, recall, settings and migration boundaries", async () => {
  for (const [slug, required] of [
    [
      "event-concept-memory",
      [
        "bot_experiences",
        "bot_experience_updates",
        "bot_experience_evidence",
        "lifecycle",
        "validity",
        "target=bot",
        "setting_review",
        "knowledge_records",
      ],
    ],
    ["long-term-rules", ["setting_key", "override", "supplement", "supersedesId"]],
    ["admin-web", ["knowledge_records", "knowledge_legacy_archive", "只读"]],
    ["web-evidence", ["推文", "实际可见", "不臆测"]],
  ]) {
    const source = await readFile(new URL(`src/content/docs/${slug}.md`, root), "utf8");
    for (const text of required) assert.ok(source.includes(text), `${slug} 缺少边界：${text}`);
  }
});

test("architecture lessons explain choices without claiming mock delegation or training as model validation", async () => {
  for (const [slug, required] of [
    ["model-selection", ["learn:costs", "缓存", "量化", "推理预算", "0.0068"]],
    ["agent-workflow", ["learn:workflow", "Harness", "控制流", "no_evidence", "取消"]],
    ["subagents", ["learn:delegates", "一次性", "partial", "独立上下文", "总预算"]],
    ["adaptation", ["LoRA", "参数", "冻结", "独立测试集", "没有执行真实训练"]],
  ]) {
    const page = await html(slug);
    for (const text of required) assert.ok(page.includes(text), `${slug} 缺少：${text}`);
  }
});

test("conversation lessons connect protocol, task design, validation and completion boundaries", async () => {
  for (const [slug, required] of [
    ["conversation", ["learn:chat", "assistant", "并发", "失败", "练习"]],
    ["prompt-design", ["learn:prompt", "JSON", "评分", "注入", "练习"]],
    ["structured-output", ["learn:structured", "json_schema", "null", "否定", "练习"]],
    ["streaming", ["learn:stream", "[DONE]", "取消", "UTF-8", "练习"]],
  ]) {
    const page = await html(slug);
    for (const text of required) assert.ok(page.includes(text), `${slug} 缺少：${text}`);
  }
});

test("external lessons separate transport, untrusted evidence, media coverage and actual execution", async () => {
  // 读正文源码，避免侧栏中的标题让内容缺漏也误通过。
  for (const [slug, required] of [
    [
      "external-connections",
      ["learn:connections", "2025-11-25", "tools/list", "isError", "Resources", "Prompts"],
    ],
    ["web-evidence", ["learn:search", "SSRF", "间接提示注入", "正文", "不是通用"]],
    ["multimodal-input", ["learn:media", "Base64", "OCR", "ASR", "coverage", "1×1"]],
    ["speech-delivery", ["learn:speech", "PCM", "Opus", "delivery_unknown", "没有产生可播放音频"]],
    [
      "execution-safety",
      ["learn:execution", "count", "sum", "不是 JavaScript 沙箱", "凭据", "审批"],
    ],
  ]) {
    const source = await readFile(new URL(`src/content/docs/${slug}.md`, root), "utf8");
    for (const text of required) assert.ok(source.includes(text), `${slug} 缺少：${text}`);
  }
});

test("production lessons distinguish retries, durable approval, evaluation evidence and private telemetry", async () => {
  for (const [slug, required] of [
    ["reliability", ["learn:reliability", "AbortSignal", "27", "推理", "并发", "副作用"]],
    [
      "approval-recovery",
      ["learn:approvals", "digest", "running", "unknown", "Exactly Once", "不读生产"],
    ],
    [
      "evaluation",
      ["learn:evaluate", "label_mismatch", "独立测试集", "模型裁判", "退出 2", "不是测得模型"],
    ],
    ["observability", ["learn:trace", "parentId", "白名单", "缺失", "不是 OpenTelemetry"]],
  ]) {
    const source = await readFile(new URL(`src/content/docs/${slug}.md`, root), "utf8");
    for (const text of required) assert.ok(source.includes(text), `${slug} 缺少：${text}`);
  }
});

test("independent capstone provides an integrated workflow and honest end-to-end acceptance", async () => {
  const source = await readFile(new URL("src/content/docs/independent-capstone.md", root), "utf8");
  for (const required of [
    "learn:assistant",
    "/revise",
    "/approve",
    "--workspace",
    "--live",
    "--agent",
    "--semantic",
    "/confirm",
    "/compact",
    "terminal.test.mjs",
    "关键词",
    "unknown",
    "模拟交付",
    "独立",
    "模型效果",
    "未实现",
    "不是 token",
  ])
    assert.ok(source.includes(required), `独立结课缺少：${required}`);
});

test("new learning bridges provide concrete inputs, practice and protocol differences", async () => {
  for (const [slug, terms] of [
    ["ai-basics", ["9906", "1917", "0.85", "inference", "reasoning"]],
    ["model-call", ["/v1/responses", "max_output_tokens", "createOpenAI", "first-call.mjs"]],
    [
      "provider-setup",
      ["COURSE_PROTOCOL", "chat-completions", "responses", "DeepSeek", "Gemini", "AUTH", "TIMEOUT"],
    ],
    ["memory-lifecycle", ["learn:remember", "/confirm", "不再喜欢", "小周"]],
    ["context-management", ["learn:summary", "summaryRequest", "/compact"]],
    ["retrieval", ["Precision", "Recall", "0.333"]],
    ["external-connections", ["runMcpAssistant", "model-c1", "inputSchema"]],
    ["evaluation", ["事实／限制／来源", "0／0／1"]],
    ["workbook", ["--starter", "cases.mjs", "solutions.mjs"]],
  ]) {
    const source = await readFile(new URL(`src/content/docs/${slug}.md`, root), "utf8");
    for (const term of terms) assert.ok(source.includes(term), `${slug}: 缺少教学连接 ${term}`);
  }
});

test("local lesson media exists and the poster remains accessible", async () => {
  for (const slug of ["", ...slugs]) {
    const page = await html(slug);
    for (const [, asset] of page.matchAll(/<img[^>]+src="(\/nyarbot\/lessons\/[^"#?]+)"/gu))
      await access(new URL(`dist/${asset.replace("/nyarbot/", "")}`, root));
  }
  const poster = await readFile(new URL("public/lessons/notice.svg", root), "utf8");
  assert.match(poster, /<title/);
  assert.match(poster, /<desc/);
  assert.ok((await html("multimodal-input")).includes("/nyarbot/lessons/notice.svg"));
});
