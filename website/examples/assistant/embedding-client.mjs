// 独立的 Embeddings 协议子集，不复用聊天消息字段。
export function createEmbeddingClient({ endpoint, apiKey, model, fetchImpl = fetch }) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("Embedding 端点无效");
  }
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !apiKey ||
    !model
  )
    throw new Error("Embedding 需要无附加凭据的 HTTPS 地址、密钥与模型 ID");
  return Object.assign(
    async (texts) => {
      if (
        !Array.isArray(texts) ||
        !texts.length ||
        texts.length > 32 ||
        texts.some((text) => typeof text !== "string" || !text.trim() || text.length > 2_000)
      ) {
        throw new Error("Embedding 输入超过教学批次或文本上限");
      }
      const response = await fetchImpl(url, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, input: texts, encoding_format: "float" }),
      });
      if (!response.ok) throw new Error(`Embedding HTTP ${response.status}；不会自动重试`);
      const body = await response.json();
      if (!Array.isArray(body.data) || body.data.length !== texts.length)
        throw new Error("Embedding 批次数不符");
      const vectors = new Array(texts.length);
      for (const item of body.data) {
        if (
          !Number.isInteger(item.index) ||
          item.index < 0 ||
          item.index >= texts.length ||
          vectors[item.index] ||
          !Array.isArray(item.embedding) ||
          !item.embedding.length ||
          item.embedding.length > 4_096 ||
          item.embedding.some((value) => !Number.isFinite(value))
        ) {
          throw new Error("Embedding 响应索引或向量无效");
        }
        vectors[item.index] = item.embedding;
      }
      const dimensions = vectors[0].length;
      if (vectors.some((vector) => vector.length !== dimensions || Math.hypot(...vector) === 0)) {
        throw new Error("Embedding 维度不一致或返回零向量");
      }
      return vectors;
    },
    { modelId: model },
  );
}
