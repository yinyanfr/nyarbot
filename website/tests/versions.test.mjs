import test from "node:test";
import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { versionLinks, versions } from "../src/version-links.mjs";

const root = new URL("../", import.meta.url);
const page = (path) => readFile(new URL(`dist/${path}index.html`, root), "utf8");

test("version switch keeps matching pages and falls back when the old course has no counterpart", () => {
  assert.deepEqual(versionLinks("/nyarbot/model-call/"), {
    legacy: false,
    current: "/nyarbot/model-call/",
    archive: "/nyarbot/v1/model-call/",
  });
  assert.deepEqual(versionLinks("/nyarbot/v1/model-call/"), {
    legacy: true,
    current: "/nyarbot/model-call/",
    archive: "/nyarbot/v1/model-call/",
  });
  assert.equal(versionLinks("/nyarbot/provider-setup/").archive, "/nyarbot/v1/");
  assert.equal(versionLinks("/nyarbot/new-future-lesson/").current, "/nyarbot/new-future-lesson/");
  assert.equal(versionLinks("/nyarbot/v1/").legacy, true);
  assert.equal(versionLinks("/nyarbot/v1").current, "/nyarbot/");
});

test("legacy archive is pinned and the deployment includes every archived route", async () => {
  assert.match(versions.legacy.commit, /^[a-f0-9]{40}$/);
  assert.equal(
    createHash("sha256")
      .update(await readFile(new URL(versions.legacy.archive, root)))
      .digest("hex"),
    versions.legacy.sha256,
  );
  for (const slug of versions.legacy.pages) {
    const body = await page(`v1/${slug ? `${slug}/` : ""}`);
    assert.ok(body.includes("原版归档"), slug);
    assert.ok(body.includes(versions.legacy.commit.slice(0, 7)), slug);
    assert.ok(body.includes('aria-label="选择课程版本"'), slug);
    // 归档内部的绝对资源、文章与搜索路径必须留在 v1。
    for (const [, path] of body.matchAll(/(?:src|href)="(\/nyarbot\/[^"#?]+)"/gu)) {
      if (path.startsWith("/nyarbot/v1/"))
        await stat(new URL(`dist/${path.slice("/nyarbot/".length)}`, root));
    }
  }
  const sourceMap = await page("v1/source-map/");
  assert.ok(sourceMap.includes(`/tree/${versions.legacy.commit}`));
  assert.ok(!sourceMap.includes("github.com/yinyanfr/nyarbot/tree/main"));
});

test("versions have distinct documents, asset roots and independent search indexes", async () => {
  const current = await page("");
  const archive = await page("v1/");
  assert.ok(current.includes("从一次请求开始"));
  assert.ok(archive.includes("会写程序，没接触过 AI"));
  assert.ok(current.includes('aria-label="选择课程版本"'));
  assert.ok(archive.includes("/nyarbot/v1/_astro/"));
  assert.ok(!current.includes("/nyarbot/v1/_astro/"));
  for (const path of ["dist/pagefind/pagefind.js", "dist/v1/pagefind/pagefind.js"])
    await stat(new URL(path, root));
});
