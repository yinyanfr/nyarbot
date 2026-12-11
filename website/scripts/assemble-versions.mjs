import { createHash } from "node:crypto";
import { readFile, mkdir, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import { join, posix } from "node:path";
const website = fileURLToPath(new URL("../", import.meta.url));
const versions = JSON.parse(await readFile(join(website, "versions.json"), "utf8"));
const archive = join(website, versions.legacy.archive);
const hash = createHash("sha256")
  .update(await readFile(archive))
  .digest("hex");
if (hash !== versions.legacy.sha256) throw new Error("原版归档校验失败，停止发布");
const paths = execFileSync("tar", ["-tzf", archive], { encoding: "utf8" }).trim().split("\n");
if (paths.some((path) => path.startsWith("/") || posix.normalize(path).split("/").includes("..")))
  throw new Error("归档包含越界路径");
const entries = execFileSync("tar", ["-tvzf", archive], { encoding: "utf8" }).trim().split("\n");
if (entries.some((entry) => !["d", "-"].includes(entry[0])))
  throw new Error("归档不允许符号链接或特殊文件");
const destination = join(website, "dist/v1");
await rm(destination, { recursive: true, force: true });
await mkdir(destination, { recursive: true });
execFileSync("tar", ["-xzf", archive, "-C", destination]);
console.log(`已组合重编版与原版 v1（${versions.legacy.commit.slice(0, 7)}）`);
