export function cosine(a, b) {
  if (
    !Array.isArray(a) ||
    !Array.isArray(b) ||
    !a.length ||
    a.length !== b.length ||
    [...a, ...b].some((value) => !Number.isFinite(value))
  )
    throw new Error("向量维度或数值无效");
  const normA = Math.hypot(...a);
  const normB = Math.hypot(...b);
  if (!Number.isFinite(normA) || !Number.isFinite(normB) || normA === 0 || normB === 0) {
    throw new Error("不能比较零向量或超出范围的向量");
  }
  return a.reduce((sum, value, index) => sum + (value / normA) * (b[index] / normB), 0);
}

// 人工设计的查表向量，不是 Embedding 模型，不泛化到未知文本。
const fixtureVectors = new Map([
  ["周末爱好", [1, 0, 0]],
  ["有空爱拿望远镜看星星", [0.98, 0.1, 0]],
  ["周末爱好是做面包", [0.7, 0.7, 0]],
  ["现在喜欢游泳", [0.6, 0, 0.8]],
]);
export const fixtureEmbed = Object.assign(
  async (texts) =>
    texts.map((text) => {
      const vector = fixtureVectors.get(text);
      if (!vector) throw new Error("人工向量表没有此文本；请显式补充演示数据或配置真实模型");
      return [...vector];
    }),
  { modelId: "handwritten-demo-v1" },
);

export async function buildIndex(scope, embed) {
  const records = scope.list(); // 先按身份取得获准资料，再考虑发送到外部 Embedding 服务。
  if (!records.length) return [];
  const vectors = await embed(records.map((record) => record.value));
  if (vectors.length !== records.length || !embed.modelId)
    throw new Error("向量批次或模型标识无效");
  return records.map((record, index) => {
    cosine(vectors[index], vectors[index]);
    return {
      owner: record.owner,
      id: record.id,
      revision: record.revision,
      text: record.value,
      modelId: embed.modelId,
      vector: vectors[index],
    };
  });
}

export async function retrieve(
  scope,
  query,
  { embed = fixtureEmbed, index = [], topK = 3, minSimilarity = 0.2 } = {},
) {
  if (
    !Number.isInteger(topK) ||
    topK < 1 ||
    topK > 10 ||
    !Number.isFinite(minSimilarity) ||
    minSimilarity < -1 ||
    minSimilarity > 1
  ) {
    throw new Error("检索预算或阈值无效");
  }
  const [queryVector] = await embed([query]);
  const lexical = scope.search(query);
  // 重新读取当前记录：旧向量不能让已删除、已更新或别人的资料重新进入结果。
  const current = scope.list();
  const semantic = current
    .flatMap((record) => {
      const item = index.find(
        (entry) =>
          entry.owner === record.owner &&
          entry.id === record.id &&
          entry.revision === record.revision &&
          entry.text === record.value &&
          entry.modelId === embed.modelId,
      );
      if (!item) return [];
      const score = cosine(queryVector, item.vector);
      return score >= minSimilarity ? [{ record, score }] : [];
    })
    .sort((a, b) => b.score - a.score || a.record.id.localeCompare(b.record.id));
  const merged = new Map();
  // RRF 融合排名，不直接相加不可比的关键词分数和余弦值。
  for (const [kind, ranking] of [
    ["lexical", lexical],
    ["semantic", semantic.map((item) => item.record)],
  ]) {
    ranking.forEach((record, rank) => {
      const result = merged.get(record.id) ?? { record, score: 0, ranks: {} };
      result.score += 1 / (60 + rank + 1);
      result.ranks[kind] = rank + 1;
      merged.set(record.id, result);
    });
  }
  return [...merged.values()]
    .sort((a, b) => b.score - a.score || a.record.id.localeCompare(b.record.id))
    .slice(0, topK);
}

export async function answerFromEvidence(callModel, question, results, buildContext) {
  if (!results.length)
    return { text: "这次没有找到可用资料，无法确定。", modelCalls: 0, evidence: [] };
  const context = buildContext({ question, evidence: results.map((item) => item.record) });
  if (!context.includedEvidence.length) {
    return { text: "资料未能放入上下文预算，无法确定。", modelCalls: 0, evidence: [] };
  }
  const response = await callModel(context.messages);
  if (response.tool_calls?.length) throw new Error("检索问答阶段不执行额外工具");
  return { text: response.content, modelCalls: 1, evidence: context.includedEvidence, context };
}
