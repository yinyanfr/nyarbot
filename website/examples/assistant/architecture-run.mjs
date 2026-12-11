import { estimateCost, runWorkflow, runDelegates } from "./architecture.mjs";

const [stage, ...flags] = process.argv.slice(2);
if (!["costs", "workflow", "delegates"].includes(stage) || flags.length) {
  throw new Error(
    "用法：node architecture-run.mjs costs|workflow|delegates；仅离线，不支持 --live",
  );
}
console.log("离线练习：虚构单价与固定工作者，不联网、不读取密钥，不代表真实模型效果。");
if (stage === "costs") {
  const rates = { input: 2, cached: 0.5, output: 8 };
  const first = estimateCost({ inputTokens: 1_000, cachedTokens: 0, outputTokens: 200 }, rates);
  const second = estimateCost({ inputTokens: 1_800, cachedTokens: 800, outputTokens: 100 }, rates);
  console.log(
    JSON.stringify(
      {
        fictionalRatesPerMillion: rates,
        first,
        second,
        total: first + second,
        note: "同一虚构货币；输入含工具与历史；输出含本例所有计费输出",
      },
      null,
      2,
    ),
  );
} else {
  const records = [
    { owner: "learner-1", id: "notice-1", text: "观星活动安排在周六晚上。" },
    { owner: "learner-1", id: "notice-2", text: "烘焙活动安排在周日下午。" },
    { owner: "other", id: "private", text: "不能发送给当前工作者的资料。" },
  ];
  const worker = async ({ records: input }) => ({ sourceId: input[0].id, quote: input[0].text });
  const run = stage === "workflow" ? runWorkflow : runDelegates;
  console.log(JSON.stringify(await run({ records, owner: "learner-1", worker }), null, 2));
}
