import { CourseError } from "./errors.mjs";

// 应用沿用消息与调用 ID；只有这一层了解 Responses 的 Items。
export function responsesRequest(messages, fields) {
  const input = messages.flatMap((message) => {
    if (message.role === "tool") {
      return [
        { type: "function_call_output", call_id: message.tool_call_id, output: message.content },
      ];
    }
    if (message.role === "assistant" && message.providerItems) return message.providerItems;
    if (message.tool_calls?.length) {
      return [
        ...(message.content ? [{ role: "assistant", content: message.content }] : []),
        ...message.tool_calls.map((call) => ({
          type: "function_call",
          call_id: call.id,
          name: call.function.name,
          arguments: call.function.arguments,
        })),
      ];
    }
    return [
      { role: message.role === "system" ? "developer" : message.role, content: message.content },
    ];
  });
  const { tools, response_format: format, ...other } = fields;
  return {
    ...other,
    input,
    store: false,
    reasoning: { effort: "none" },
    max_output_tokens: 800,
    ...(tools?.length
      ? { tools: tools.map(({ function: fn }) => ({ type: "function", ...fn, strict: true })) }
      : {}),
    ...(format ? { text: { format: { type: "json_schema", ...format.json_schema } } } : {}),
  };
}

export function responsesMessage(body) {
  if (body?.status === "incomplete") throw new CourseError("INCOMPLETE", "输出未完成");
  if (body?.status !== "completed" || !Array.isArray(body.output)) {
    throw new CourseError("PROTOCOL", "Responses 缺少 completed 和 output");
  }
  const calls = [];
  const text = [];
  const ids = new Set();
  for (const item of body.output) {
    if (!item || typeof item !== "object" || (item.status && item.status !== "completed")) {
      throw new CourseError("PROTOCOL", "输出项目未完成或无效");
    }
    if (item.type === "function_call") {
      if (
        typeof item.call_id !== "string" ||
        !item.call_id ||
        ids.has(item.call_id) ||
        typeof item.name !== "string" ||
        !item.name ||
        typeof item.arguments !== "string"
      ) {
        throw new CourseError("PROTOCOL", "工具调用格式无效");
      }
      ids.add(item.call_id);
      calls.push({
        id: item.call_id,
        type: "function",
        function: { name: item.name, arguments: item.arguments },
      });
    } else if (
      item.type === "message" &&
      item.role === "assistant" &&
      Array.isArray(item.content)
    ) {
      for (const part of item.content) {
        if (part.type === "refusal") throw new CourseError("REFUSAL", "模型拒绝");
        if (part.type !== "output_text" || typeof part.text !== "string") {
          throw new CourseError("PROTOCOL", "不支持的输出内容");
        }
        text.push(part.text);
      }
    } else if (item.type !== "reasoning") {
      throw new CourseError("PROTOCOL", "不支持的 Responses 项目");
    }
  }
  if (!calls.length && !text.join("").trim())
    throw new CourseError("PROTOCOL", "响应没有文本或调用");
  return {
    role: "assistant",
    content: text.join("") || null,
    ...(calls.length ? { tool_calls: calls } : {}),
    providerItems: structuredClone(body.output),
  };
}
