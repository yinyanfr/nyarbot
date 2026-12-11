import { onlineConfig, describeError } from "./errors.mjs";
import { createClient } from "./client.mjs";
import { mockFetch, mockResponsesFetch } from "./mock.mjs";
import { runToolLoop } from "./tools.mjs";
import { buildSummaryMessages, createConversation } from "./conversation.mjs";
import { extractNotice } from "./structured.mjs";
import { createStreamClient } from "./streaming.mjs";

const [stage = "single", ...flags] = process.argv.slice(2);
if (
  !["single", "chat", "prompt", "structured", "stream", "tools"].includes(stage) ||
  flags.some(
    (flag) =>
      flag !== "--live" && flag !== "--responses" && !(stage === "stream" && flag === "--cancel"),
  )
) {
  throw new Error(
    "用法：node run.mjs single|chat|prompt|structured|stream|tools [--live]；stream 可加 --cancel",
  );
}
const live = flags.includes("--live");
const config = live
  ? { ...onlineConfig(), ...(flags.includes("--responses") ? { protocol: "responses" } : {}) }
  : {
      endpoint: "https://example.invalid/chat/completions",
      apiKey: "offline-placeholder",
      model: "offline-script",
      protocol: flags.includes("--responses") ? "responses" : "chat-completions",
      fetchImpl: flags.includes("--responses")
        ? async (url, options) => {
            console.log("离线实际请求正文：", options.body);
            return mockResponsesFetch(url, options);
          }
        : mockFetch,
    };

console.log(
  live
    ? "在线实验：请求会发送到你配置的服务，可能产生费用。"
    : "离线练习：固定剧本，不访问网络，不读取真实密钥。",
);
try {
  const callModel = createClient(config);
  const source = { id: "notice-1", text: "观星活动安排在周六。" };
  if (stage === "single") {
    const response = await callModel([
      { role: "system", content: "你是简洁的学习助手。" },
      { role: "user", content: "请用一句话介绍你能怎样帮助我学习。" },
    ]);
    if (response.tool_calls) throw new Error("本阶段不执行工具");
    console.log(response.content);
  } else if (stage === "tools") {
    const result = await runToolLoop(callModel);
    console.log(JSON.stringify(result, null, 2));
  } else if (stage === "chat") {
    const conversation = createConversation(callModel);
    console.log(await conversation.ask("我叫小林。"));
    console.log(await conversation.ask("我叫什么名字？"));
    console.log(JSON.stringify(conversation.messages, null, 2));
  } else if (stage === "prompt") {
    const messages = buildSummaryMessages(source);
    console.log(JSON.stringify(messages, null, 2));
    console.log((await callModel(messages)).content);
  } else if (stage === "structured") {
    console.log(JSON.stringify(await extractNotice(callModel, source), null, 2));
  } else if (stage === "stream") {
    const controller = new AbortController();
    const cancel = () => controller.abort();
    process.once("SIGINT", cancel);
    const streamText = createStreamClient(config);
    const conversation = createConversation(async (messages) => ({
      role: "assistant",
      content: await streamText(
        messages,
        (delta) => {
          process.stdout.write(delta);
          if (flags.includes("--cancel")) controller.abort();
        },
        { signal: controller.signal },
      ),
    }));
    console.log("以下是未完成预览：");
    try {
      await conversation.ask("请用一句话介绍自己。");
      console.log(`\n生成完成，内存历史已保存 ${conversation.messages.length - 1} 条消息。`);
    } catch (error) {
      if (!controller.signal.aborted) throw error;
      console.log(
        `\n生成已取消，成功历史仍为 ${conversation.messages.length - 1} 条消息；预览不是完整回答。`,
      );
    } finally {
      process.removeListener("SIGINT", cancel);
    }
  }
} catch (error) {
  console.error(describeError(error));
  process.exitCode = 1;
}
