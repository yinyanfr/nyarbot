import { mkdtempSync, unlinkSync, rmdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openMemory } from "./memory.mjs";
import { buildContext } from "./context.mjs";
import { fixtureEmbed, cosine, buildIndex, retrieve, answerFromEvidence } from "./retrieval.mjs";
import { createEmbeddingClient } from "./embedding-client.mjs";
import { createClient } from "./client.mjs";
import { mockFetch } from "./mock.mjs";

const [stage = "memory", ...flags] = process.argv.slice(2);
if (
  !["memory", "context", "embeddings", "retrieval"].includes(stage) ||
  flags.some((flag) => flag !== "--live") ||
  (flags.includes("--live") && !["embeddings", "retrieval"].includes(stage))
) {
  throw new Error(
    "用法：node knowledge-run.mjs memory|context|embeddings|retrieval；后两项可加 --live",
  );
}
const live = flags.includes("--live");
console.log(
  live
    ? "在线实验：发送虚构资料，可能计费；Embedding 与聊天服务分别配置。"
    : "离线练习：不联网，不读取真实密钥；语义向量来自人工查表，不是模型。",
);

let store;
let directory;
let path;
try {
  const embed = live
    ? createEmbeddingClient({
        endpoint: process.env.COURSE_EMBEDDING_ENDPOINT,
        apiKey: process.env.COURSE_EMBEDDING_API_KEY,
        model: process.env.COURSE_EMBEDDING_MODEL,
      })
    : fixtureEmbed;
  // 先验证两种服务配置，避免聊天配置缺失时已经产生向量调用费用。
  const call =
    stage === "retrieval"
      ? createClient(
          live
            ? {
                endpoint: process.env.COURSE_ENDPOINT,
                apiKey: process.env.COURSE_API_KEY,
                model: process.env.COURSE_MODEL,
              }
            : {
                endpoint: "https://example.invalid/chat/completions",
                apiKey: "offline",
                model: "offline",
                fetchImpl: mockFetch,
              },
        )
      : undefined;
  if (stage === "embeddings") {
    const vectors = await embed(["周末爱好", "有空爱拿望远镜看星星"]);
    console.log(
      JSON.stringify(
        {
          model: embed.modelId,
          dimensions: vectors[0].length,
          similarity: cosine(vectors[0], vectors[1]),
        },
        null,
        2,
      ),
    );
  } else if (stage === "context") {
    console.log(
      JSON.stringify(
        buildContext(
          {
            question: "最近在讨论什么？",
            summary: "更早的聊天曾讨论观星；这是有损摘要，不是行为规则。",
            turns: [
              [
                { role: "user", content: "旧问题".repeat(200) },
                { role: "assistant", content: "旧回答".repeat(200) },
              ],
              [
                { role: "user", content: "我们在聊望远镜。" },
                { role: "assistant", content: "可以继续讨论选择。" },
              ],
            ],
          },
          { maxCharacters: 600, reserveOutputCharacters: 100 },
        ),
        null,
        2,
      ),
    );
  } else {
    directory = mkdtempSync(join(tmpdir(), "cat-ai-course-"));
    path = join(directory, "teaching.sqlite");
    store = openMemory(path);
    let scope = store.forOwner("learner-1");
    scope.addSource({ id: "message-1", text: "我有空爱拿望远镜看星星" });
    const first = scope.remember({
      id: "sky",
      topic: "兴趣",
      value: "有空爱拿望远镜看星星",
      sourceId: "message-1",
      quote: "我有空爱拿望远镜看星星",
    });
    if (stage === "memory") {
      store.close();
      store = undefined;
      store = openMemory(path);
      scope = store.forOwner("learner-1");
      console.log("重新打开独立 SQLite 后：", JSON.stringify(scope.list()));
      scope.addSource({ id: "message-2", text: "我现在喜欢游泳" });
      const updated = scope.revise({
        id: "sky",
        topic: "兴趣",
        value: "现在喜欢游泳",
        sourceId: "message-2",
        quote: "我现在喜欢游泳",
        expectedRevision: first.revision,
      });
      console.log("修订后：", JSON.stringify(updated));
      console.log("旧关键词命中数：", scope.search("望远镜").length);
      scope.forget("sky");
      scope.removeSource("message-1");
      scope.removeSource("message-2");
      console.log("删除事实与演示来源后，当前记忆数：", scope.list().length);
    } else {
      scope.addSource({ id: "message-2", text: "我的周末爱好是做面包" });
      scope.remember({
        id: "bread",
        topic: "烘焙",
        value: "周末爱好是做面包",
        sourceId: "message-2",
        quote: "我的周末爱好是做面包",
      });
      const index = await buildIndex(scope, embed);
      const results = await retrieve(scope, "周末爱好", { embed, index });
      console.log(
        JSON.stringify(
          {
            ranking: results,
            answer: await answerFromEvidence(call, "我有哪些周末爱好？", results, buildContext),
          },
          null,
          2,
        ),
      );
    }
  }
} catch {
  console.error("练习未完成。检查输入、修订号、预算与服务配置；不会自动重试。");
  process.exitCode = 1;
} finally {
  if (store) store.close();
  if (path && existsSync(path)) unlinkSync(path);
  if (directory) rmdirSync(directory);
}
