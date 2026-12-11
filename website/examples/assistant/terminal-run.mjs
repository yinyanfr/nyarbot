import { onlineConfig, describeError } from "./errors.mjs";
import { createInterface } from "node:readline";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createEmbeddingClient } from "./embedding-client.mjs";
import { createClient } from "./client.mjs";
import { openTerminalAssistant, terminalHelp } from "./terminal-assistant.mjs";

async function main() {
  const flags = process.argv.slice(2);
  let live = false;
  let directory;
  let mode = "workflow";
  let semantic = false;
  for (let i = 0; i < flags.length; i++) {
    if (flags[i] === "--live" && !live) live = true;
    else if (flags[i] === "--agent") mode = "agent";
    else if (flags[i] === "--semantic") semantic = true;
    else if (
      flags[i] === "--workspace" &&
      !directory &&
      flags[i + 1] &&
      !flags[i + 1].startsWith("--")
    )
      directory = resolve(flags[++i]);
    else
      throw new Error(
        "用法：learn:assistant -- [--live] [--agent] [--semantic] [--workspace 专属目录]",
      );
  }
  if (semantic && !live) throw new Error("--semantic 需要显式 --live 和向量服务配置");
  let callModel;
  if (live) {
    callModel = createClient(onlineConfig());
  }
  if (directory) {
    // 不接收任意数据库路径；拒绝没有教学标记的已有目录，不接触机器人数据。
    const marker = join(directory, ".course-assistant-v1");
    try {
      mkdirSync(directory, { mode: 0o700 });
      writeFileSync(marker, "course-assistant-v1\n", { flag: "wx", mode: 0o600 });
    } catch (error) {
      if (error.code !== "EEXIST" || readFileSync(marker, "utf8") !== "course-assistant-v1\n")
        throw new Error("只能使用新建或带有效教学标记的专属目录");
    }
  }
  const assistant = openTerminalAssistant({
    mode,
    ...(semantic
      ? {
          embed: createEmbeddingClient({
            endpoint: process.env.COURSE_EMBEDDING_ENDPOINT,
            apiKey: process.env.COURSE_EMBEDDING_API_KEY,
            model: process.env.COURSE_EMBEDDING_MODEL,
          }),
        }
      : {}),
    ...(directory
      ? {
          memoryPath: join(directory, "course-memory.sqlite"),
          actionsPath: join(directory, "course-actions.sqlite"),
        }
      : {}),
    ...(callModel ? { callModel } : {}),
  });
  console.log(
    live
      ? "在线回答：最多 12 次请求，每次 15 秒，不重试。资料和近期对话会发送到配置服务。"
      : "离线固定摘录：不联网、不读密钥，不代表模型理解能力。",
  );
  console.log("发布始终为模拟交付；/evaluate 始终为固定输出评分。默认内存库，退出即丢失。");
  console.log(`运行模式：${mode}；检索：${semantic ? "混合向量" : "关键词"}。`);
  console.log(terminalHelp.join("\n"));
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity, terminal: false });
  try {
    let lines = 0;
    for await (const line of rl) {
      if (++lines > 100) throw new Error("本次终端最多处理 100 行");
      if (line.trim() === "/quit") break;
      if (!line.trim()) continue;
      try {
        const result = await assistant.handle(line);
        // JSON 转义终端控制字符，原文不作为格式串或命令执行。
        console.log(JSON.stringify({ result }));
      } catch (error) {
        console.log(JSON.stringify({ error: describeError(error) }));
      }
    }
  } finally {
    rl.close();
    assistant.close();
  }
}

main().catch((error) => {
  console.error(describeError(error));
  process.exitCode = 1;
});
