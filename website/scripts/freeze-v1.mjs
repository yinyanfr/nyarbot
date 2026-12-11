// 手动归档工具；日常构建只解压固定产物，不执行旧源码或安装旧依赖。
import { mkdtemp, readFile, writeFile, cp, rm, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
const website = fileURLToPath(new URL("../", import.meta.url));
const manifestPath = join(website, "versions.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const temporary = await mkdtemp(join(tmpdir(), "nyarbot-course-v1-"));
try {
  const source = execFileSync("git", ["archive", manifest.legacy.commit, "website"], {
    cwd: join(website, ".."),
    maxBuffer: 16 * 1024 * 1024,
  });
  execFileSync("tar", ["-x", "-C", temporary], { input: source });
  const archived = join(temporary, "website");
  const originalLock = await readFile(join(archived, "package-lock.json"));
  if (!originalLock.equals(await readFile(join(website, "package-lock.json"))))
    throw new Error("归档依赖与当前锁文件不同，请在隔离目录安装对应依赖后构建，不可混用");
  await cp(join(website, "node_modules"), join(archived, "node_modules"), {
    recursive: true,
    dereference: true,
    mode: constants.COPYFILE_FICLONE,
  });
  for (const name of ["CourseHeader.astro", "VersionSwitcher.astro", "ArchiveBanner.astro"])
    await cp(join(website, "src/components", name), join(archived, "src/components", name));
  await cp(join(website, "src/version-links.mjs"), join(archived, "src/version-links.mjs"));
  await cp(manifestPath, join(archived, "versions.json"));
  const configPath = join(archived, "astro.config.mjs");
  const config = (await readFile(configPath, "utf8")).replace(
    "disable404Route: true,",
    'disable404Route: true,\n      components: { Header: "./src/components/CourseHeader.astro", Banner: "./src/components/ArchiveBanner.astro" },',
  );
  await writeFile(configPath, config);
  // 归档的源码引用也固定在同一提交；保留旧课程正文与目录。
  const docs = join(archived, "src/content/docs");
  for (const name of await readdir(docs)) {
    if (!/\.mdx?$/.test(name)) continue;
    const path = join(docs, name);
    await writeFile(
      path,
      (await readFile(path, "utf8")).replaceAll(
        /https:\/\/github\.com\/yinyanfr\/nyarbot\/(blob|tree)\/main(?=\/|\b)/g,
        `https://github.com/yinyanfr/nyarbot/$1/${manifest.legacy.commit}`,
      ),
    );
  }
  const astroPackage = join(archived, "node_modules/astro");
  const astroBin = JSON.parse(await readFile(join(astroPackage, "package.json"), "utf8")).bin.astro;
  execFileSync(
    process.execPath,
    [join(astroPackage, astroBin), "build", "--base", manifest.legacy.base],
    { cwd: archived, stdio: "inherit" },
  );
  const archivePath = join(website, manifest.legacy.archive);
  execFileSync("tar", ["-czf", archivePath, "-C", join(archived, "dist"), "."]);
  manifest.legacy.sha256 = createHash("sha256")
    .update(await readFile(archivePath))
    .digest("hex");
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
  console.log(`原版固定于 ${manifest.legacy.commit}，归档 SHA-256: ${manifest.legacy.sha256}`);
} finally {
  await rm(temporary, { recursive: true, force: true });
}
