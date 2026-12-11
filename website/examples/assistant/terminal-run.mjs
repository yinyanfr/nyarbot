import { createInterface } from "node:readline";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createClient } from "./client.mjs";
import { openTerminalAssistant, terminalHelp } from "./terminal-assistant.mjs";

const flags = process.argv.slice(2);
let live = false;
let directory;
for (let i = 0; i < flags.length; i++) {
  if (flags[i] === "--live" && !live) live = true;
  else if (
    flags[i] === "--workspace" &&
    !directory &&
    flags[i + 1] &&
    !flags[i + 1].startsWith("--")
  )
    directory = resolve(flags[++i]);
  else throw new Error("用法：learn:assistant -- [--live] [--workspace 专属目录]");
}
let callModel;
if (live) {
  callModel = createClient({
    endpoint: process.env.COURSE_ENDPOINT,
    apiKey: process.env.COURSE_API_KEY,
    model: process.env.COURSE_MODEL,
  });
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
    } catch {
      console.log(
        JSON.stringify({ error: "操作失败：检查参数、版本、权限、期限或预算；没有自动重试。" }),
      );
    }
  }
} finally {
  rl.close();
  assistant.close();
}
