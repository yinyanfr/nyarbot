import { openMemory } from "./memory.mjs";
import { createClient } from "./client.mjs";
import { onlineConfig, describeError } from "./errors.mjs";
import { mockFetch } from "./mock.mjs";
import { proposeMemory, confirmMemory, compactHistory } from "./growth.mjs";
import { buildContext } from "./context.mjs";

const [stage, ...flags] = process.argv.slice(2);
if (!["remember", "summary"].includes(stage) || flags.some((flag) => flag !== "--live"))
  throw new Error("用法：remember|summary [--live]");
const live = flags.includes("--live");
console.log(
  live ? "在线实验：一次请求，虚构资料，可能计费。" : "离线练习：固定候选或摘要，不证明模型理解。",
);
let store;
try {
  const call = createClient(
    live
      ? onlineConfig()
      : {
          endpoint: "https://example.invalid/chat/completions",
          apiKey: "offline",
          model: "offline",
          fetchImpl: mockFetch,
        },
  );
  if (stage === "remember") {
    store = openMemory(":memory:");
    const scope = store.forOwner("local-learner");
    const candidate = await proposeMemory(call, { id: "notice-1", text: "我喜欢观星。" });
    console.log(JSON.stringify({ candidate, beforeConfirmation: scope.list().length }));
    // 固定演示脚本显式确认；交互助手的 /confirm 由操作者输入。
    console.log(JSON.stringify(confirmMemory(scope, candidate, { confirmed: true, id: "sky" })));
  } else {
    const turns = [
      [
        { role: "user", content: "观星原定周六，现已取消，新日期未定。" },
        { role: "assistant", content: "取消了，等待新通知。" },
      ],
    ];
    const compacted = await compactHistory(call, turns);
    console.log(
      JSON.stringify(
        {
          before: turns,
          summaryRequest: compacted.messages,
          after: buildContext({ question: "新日期确定了吗？", summary: compacted.summary })
            .messages,
        },
        null,
        2,
      ),
    );
  }
} catch (error) {
  console.error(describeError(error));
  process.exitCode = 1;
} finally {
  store?.close();
}
