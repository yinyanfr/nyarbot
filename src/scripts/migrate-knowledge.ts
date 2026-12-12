import "dotenv/config";
import { mkdtemp, readFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import Database from "better-sqlite3";
import { initDatabase, closeDatabase } from "../services/database.js";
import { redistributeLegacyKnowledge } from "../services/knowledge-migration.js";

export async function migrateKnowledge(args: string[]) {
  const apply = args.includes("--apply");
  const option = (name: string) => args[args.indexOf(name) + 1];
  if (
    !args.includes("--database") ||
    !args.includes("--manifest") ||
    (apply && !args.includes("--backup"))
  )
    throw new Error(
      "用法：--database DB --manifest JSON [--apply --backup 新备份路径]；默认在临时副本预演",
    );
  const database = path.resolve(option("--database")!);
  const manifest = JSON.parse(await readFile(option("--manifest")!, "utf8")) as unknown;
  const temp = await mkdtemp(path.join(tmpdir(), "nyarbot-memory-migration-"));
  const destination = apply ? path.resolve(option("--backup")!) : path.join(temp, "preview.sqlite");
  if (destination === database) throw new Error("备份不能覆盖原库");
  // Exclusive file creation prevents accidentally overwriting a previous backup.
  const { open } = await import("node:fs/promises");
  const reserved = await open(destination, "wx", 0o600);
  await reserved.close();
  const source = new Database(database, { readonly: true, fileMustExist: true });
  try {
    await source.backup(destination);
    await chmod(destination, 0o600);
    source.close();
    const db = initDatabase(apply ? database : destination);
    const result = redistributeLegacyKnowledge(manifest);
    if (
      db.pragma("integrity_check", { simple: true }) !== "ok" ||
      (db.pragma("foreign_key_check") as unknown[]).length
    )
      throw new Error("迁移后 SQLite 校验失败");
    return { apply, backup: apply ? destination : null, ...result };
  } finally {
    if (source.open) source.close();
    closeDatabase();
    await rm(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  migrateKnowledge(process.argv.slice(2)).then(
    (result) => console.log(JSON.stringify(result)),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : "迁移失败");
      process.exitCode = 1;
    },
  );
