// 这是固定教学剧本，不理解语言，不预测 token，也不会选择任意工具。
// 保留 HTTP 请求/响应的形状，让离线和在线路径复用相同的适配器与循环。
export async function mockFetch(_url, options) {
  const request = JSON.parse(options.body);
  if (request.stream) return mockStreamResponse();
  const result = request.messages.findLast((message) => message.role === "tool");
  let message;
  let finishReason = "stop";
  const evidence = request.messages
    .filter((item) => {
      if (item.role !== "user") return false;
      try {
        return JSON.parse(item.content).kind === "retrieved_evidence";
      } catch {
        return false;
      }
    })
    .map((item) => JSON.parse(item.content));
  if (evidence.length) {
    message = {
      role: "assistant",
      content: evidence
        .map((item) => `根据 ${item.sourceId}（${item.id}@${item.revision}）：${item.value}`)
        .join("；"),
    };
  } else if (request.response_format) {
    message = {
      role: "assistant",
      content: JSON.stringify({ topic: "观星", day: "周六", quote: "观星活动安排在周六。" }),
    };
  } else if (request.messages[0]?.content.startsWith("任务：概括给定通知")) {
    message = { role: "assistant", content: "观星活动安排在周六，地点未说明。[notice-1]" };
  } else if (request.messages.some((item) => item.content === "我叫小林。")) {
    message = {
      role: "assistant",
      content: request.messages.at(-1).content === "我叫什么名字？" ? "你叫小林。" : "你好，小林。",
    };
  } else if (request.tools?.length && !result) {
    finishReason = "tool_calls";
    message = {
      role: "assistant",
      content: null,
      tool_calls: [
        {
          id: "call-note-1",
          type: "function",
          function: { name: "lookupNote", arguments: '{"topic":"观星"}' },
        },
      ],
    };
  } else {
    const note = result ? JSON.parse(result.content).matches?.[0] : null;
    message = {
      role: "assistant",
      content: result
        ? note
          ? `根据 ${note.id}：${note.text}`
          : "没有找到资料，无法确定。"
        : "你好！这是无密钥预设响应，不是真实模型生成。",
    };
  }
  return Response.json({ choices: [{ message, finish_reason: finishReason }] });
}

function mockStreamResponse() {
  const events = [
    { choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }] },
    { choices: [{ index: 0, delta: { content: "你好，" }, finish_reason: null }] },
    { choices: [{ index: 0, delta: { content: "这是流式预览。" }, finish_reason: null }] },
    { choices: [{ index: 0, delta: {}, finish_reason: "stop" }] },
  ];
  const data =
    events.map((event) => `data: ${JSON.stringify(event)}\r\n\r\n`).join("") +
    "data: [DONE]\r\n\r\n";
  const bytes = new TextEncoder().encode(data);
  let offset = 0;
  return new Response(
    new ReadableStream({
      pull(controller) {
        if (offset === bytes.length) return controller.close();
        // 刻意按字节而不是按事件切分，包括 UTF-8 汉字和 CRLF 边界。
        controller.enqueue(bytes.slice(offset, offset + 7));
        offset = Math.min(offset + 7, bytes.length);
      },
    }),
    { headers: { "Content-Type": "text/event-stream; charset=utf-8" } },
  );
}
