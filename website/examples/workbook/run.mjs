import { cases } from "./cases.mjs";
import * as solutions from "./solutions.mjs";
const [stage = "chat", ...flags] = process.argv.slice(2);
if (!Object.hasOwn(cases, stage) || flags.some((flag) => flag !== "--starter"))
  throw new Error("用法：chat|tool|memory|retrieval [--starter]");
try {
  const solve = flags.includes("--starter")
    ? (await import(`./${stage}.start.mjs`)).solve
    : solutions[stage];
  cases[stage](solve);
  console.log(`${stage}：验收通过；这是程序机制，不评价模型效果。`);
} catch {
  console.error(`${stage}：练习未通过，请对照 cases.mjs；原始骨架故意留空。`);
  process.exitCode = 1;
}
