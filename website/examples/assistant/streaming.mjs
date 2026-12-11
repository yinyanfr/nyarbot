import { createTransport } from "./client.mjs";
import { responsesMessage } from "./responses.mjs";
import { CourseError } from "./errors.mjs";

// 教学子集：单候选、文本 delta、LF/CRLF SSE；不处理流式工具或供应商推理字段。
export async function readTextStream(response, onDelta, signal, protocol = "chat-completions") {
  if (
    !response.headers.get("content-type")?.toLowerCase().startsWith("text/event-stream") ||
    !response.body
  )
    throw new Error("服务未返回 SSE 流");
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "";
  let text = "";
  let stopped = false;
  const cancel = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      if (buffer.length > 64_000) throw new Error("SSE 缓冲超过教学上限");
      let separator;
      while ((separator = /\r?\n\r?\n/u.exec(buffer)) !== null) {
        const event = buffer.slice(0, separator.index);
        buffer = buffer.slice(separator.index + separator[0].length);
        const data = event
          .split(/\r?\n/u)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).replace(/^ /u, ""))
          .join("\n");
        if (!data) continue; // SSE 注释/心跳没有 data。
        if (protocol === "chat-completions" && data === "[DONE]") {
          if (!stopped || !text.trim()) throw new Error("流缺少正常完成状态");
          return text;
        }
        const chunk = JSON.parse(data);
        if (protocol === "responses") {
          if (chunk.type === "response.completed") {
            const final = responsesMessage(chunk.response);
            if (final.tool_calls || final.content !== text || !text.trim())
              throw new CourseError("PROTOCOL", "流式最终文本与预览不符");
            return text;
          }
          if (chunk.type === "response.incomplete") throw new CourseError("INCOMPLETE", "流被截断");
          if (chunk.type === "response.refusal.delta" || chunk.type === "response.refusal.done")
            throw new CourseError("REFUSAL", "模型拒绝");
          if (chunk.type === "response.output_text.delta" && typeof chunk.delta === "string") {
            text += chunk.delta;
            if (text.length > 8_000) throw new Error("输出超过教学上限");
            await onDelta(chunk.delta);
            signal.throwIfAborted();
          } else if (
            ![
              "response.created",
              "response.in_progress",
              "response.output_item.added",
              "response.output_item.done",
              "response.content_part.added",
              "response.content_part.done",
              "response.output_text.done",
            ].includes(chunk.type) ||
            (chunk.item && chunk.item.type !== "message") ||
            (chunk.part && chunk.part.type !== "output_text")
          ) {
            throw new CourseError("PROTOCOL", "不支持的 Responses 流事件");
          }
          continue;
        }
        const choice = chunk.choices?.[0];
        if (
          chunk.error ||
          !choice ||
          choice.index !== 0 ||
          !choice.delta ||
          choice.delta.tool_calls ||
          choice.delta.refusal ||
          (choice.delta.role && choice.delta.role !== "assistant")
        ) {
          throw new Error("流式响应超出教学支持范围");
        }
        const delta = choice.delta.content;
        if (delta !== undefined && delta !== null && typeof delta !== "string") {
          throw new Error("文本增量格式无效");
        }
        if (delta) {
          if (stopped) throw new Error("结束状态后出现文本");
          text += delta;
          if (text.length > 8_000) throw new Error("输出超过教学上限");
          await onDelta(delta); // 只是预览；上层在本函数成功返回后才提交历史。
          signal.throwIfAborted();
        }
        if (choice.finish_reason !== null && choice.finish_reason !== undefined) {
          if (choice.finish_reason !== "stop" || stopped) throw new Error("流未正常完成");
          stopped = true;
        }
      }
      if (done) throw new Error("连接结束，但未收到完整结束标记");
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export function createStreamClient(config) {
  const request = createTransport(config);
  return async function streamText(messages, onDelta, { signal } = {}) {
    const deadline = AbortSignal.timeout(15_000);
    const combined = signal ? AbortSignal.any([deadline, signal]) : deadline;
    const response = await request(messages, { stream: true }, combined);
    return readTextStream(response, onDelta, combined, config.protocol);
  };
}
