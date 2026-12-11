import assert from "node:assert/strict";
import { access, readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { course, reference, sidebar } from "../src/course.mjs";

const root = new URL("../", import.meta.url);
const slugs = [...course, reference].flatMap((group) => group.items);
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

test("built homepage includes the complete course in sidebar order", async () => {
  const home = await html("");
  let position = -1;
  for (const slug of slugs) {
    const next = home.indexOf(`href="/nyarbot/${slug}/"`, position + 1);
    assert.ok(next > position, `首页路线缺少或错序：${slug}`);
    position = next;
    assert.match(await html(slug), /<h1\b/u, `文章未生成：${slug}`);
  }
  const sourceMap = await html("source-map");
  assert.ok(sourceMap.includes('id="从当前源码开始"'));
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
