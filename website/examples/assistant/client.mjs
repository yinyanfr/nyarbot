// 一个刻意收窄的 Chat Completions 文本/工具适配器，不是通用供应商 SDK。
export function createTransport({ endpoint, apiKey, model, fetchImpl = fetch }) {
  let url;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error("模型端点必须是有效的 HTTPS 完整地址");
  }
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("模型端点必须是无凭据、查询参数或片段的 HTTPS 完整地址");
  }
  if (!apiKey || !model) throw new Error("缺少模型密钥或模型 ID");

  return async function request(messages, fields = {}, signal = AbortSignal.timeout(15_000)) {
    signal.throwIfAborted();
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ...fields, model, messages }),
      signal,
      redirect: "error",
    });
    // 不把响应正文、端点或 Authorization 写入错误日志。
    if (!response.ok) throw new Error(`模型服务 HTTP ${response.status}；本例不自动重试`);
    return response;
  };
}

export function createClient(config) {
  const request = createTransport(config);
  return async function callModel(messages, tools = [], { responseFormat } = {}) {
    const response = await request(messages, {
      ...(tools.length ? { tools } : {}),
      ...(responseFormat ? { response_format: responseFormat } : {}),
    });
    const data = await response.json();
    const choice = data.choices?.[0];
    const message = choice?.message;
    if (message?.role !== "assistant") throw new Error("响应缺少 assistant 消息");
    if (message.refusal) throw new Error("模型拒绝了本次请求");
    if (
      choice.finish_reason === "stop" &&
      typeof message.content === "string" &&
      message.content.trim() &&
      !message.tool_calls?.length
    ) {
      return { role: "assistant", content: message.content };
    }
    if (
      choice.finish_reason === "tool_calls" &&
      Array.isArray(message.tool_calls) &&
      message.tool_calls.length > 0
    ) {
      const ids = new Set();
      for (const call of message.tool_calls) {
        if (
          call?.type !== "function" ||
          typeof call.id !== "string" ||
          !call.id ||
          ids.has(call.id) ||
          typeof call.function?.name !== "string" ||
          typeof call.function?.arguments !== "string"
        ) {
          throw new Error("工具调用响应格式无效");
        }
        ids.add(call.id);
      }
      return {
        role: "assistant",
        content: message.content ?? null,
        tool_calls: message.tool_calls,
      };
    }
    throw new Error("响应未正常完成或超出教学适配器支持范围");
  };
}
