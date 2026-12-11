import { runToolLoop } from "./tools.mjs";

// 只演示 MCP 2025-11-25 的内存文本子集，不是可部署的 MCP SDK 或传输实现。
export const protocolVersion = "2025-11-25";
const noticeTool = {
  name: "read_notice",
  description: "读取当前身份可见的活动通知。",
  inputSchema: {
    type: "object",
    properties: { id: { type: "string", minLength: 1, maxLength: 40 } },
    required: ["id"],
    additionalProperties: false,
  },
};
const notices = [
  { owner: "learner-1", id: "sky", text: "观星活动在周六晚上。带上保暖衣物。" },
  { owner: "learner-2", id: "private", text: "另一个身份的私人通知。" },
];

// owner 由应用认证层绑定，不能来自模型工具参数。
export function createNoticeApi(owner) {
  if (typeof owner !== "string" || !owner.trim()) throw new Error("需要应用身份");
  return {
    read(args) {
      if (
        !args ||
        typeof args !== "object" ||
        Array.isArray(args) ||
        Object.keys(args).join(",") !== "id" ||
        typeof args.id !== "string" ||
        !args.id.trim() ||
        args.id.length > 40
      )
        throw new Error("通知参数无效");
      const notice = notices.find((item) => item.owner === owner && item.id === args.id);
      if (!notice) throw new Error("通知不存在或不可访问");
      return { id: notice.id, text: notice.text };
    },
  };
}

// wire 是 JSON 字符串；没有网络、子进程、凭据或任意工具安装。
export function createFixtureMcp(owner) {
  const api = createNoticeApi(owner);
  let state = "new";
  return async (wire) => {
    if (typeof wire !== "string" || wire.length > 8_000) throw new Error("教学请求过大");
    const request = JSON.parse(wire);
    if (!request || request.jsonrpc !== "2.0" || typeof request.method !== "string") {
      throw new Error("只接收教学 JSON-RPC 对象");
    }
    if (request.method === "notifications/initialized" && !Object.hasOwn(request, "id")) {
      if (state !== "initializing") throw new Error("初始化顺序错误");
      state = "ready";
      return undefined;
    }
    if (!Number.isSafeInteger(request.id) || request.id < 1) throw new Error("请求 ID 无效");
    const result = (value) => JSON.stringify({ jsonrpc: "2.0", id: request.id, result: value });
    const error = (code, message) =>
      JSON.stringify({
        jsonrpc: "2.0",
        id: request.id,
        error: { code, message },
      });
    if (request.method === "initialize") {
      if (state !== "new") return error(-32600, "不能重复初始化");
      state = "initializing";
      return result({
        protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: "course-fixture", version: "1.0.0" },
      });
    }
    if (state !== "ready") return error(-32600, "尚未初始化");
    if (request.method === "tools/list") return result({ tools: [noticeTool] });
    if (request.method !== "tools/call") return error(-32601, "不支持的方法");
    if (request.params?.name !== noticeTool.name) return error(-32602, "未知工具");
    try {
      const notice = api.read(request.params.arguments);
      return result({ content: [{ type: "text", text: JSON.stringify(notice) }], isError: false });
    } catch {
      return result({
        content: [{ type: "text", text: "通知参数无效、不存在或不可访问" }],
        isError: true,
      });
    }
  };
}

export async function connectFixtureMcp(exchange) {
  let nextId = 0;
  const rpc = async (method, params) => {
    const id = ++nextId;
    const wire = await exchange(JSON.stringify({ jsonrpc: "2.0", id, method, params }));
    if (typeof wire !== "string" || wire.length > 8_000) throw new Error("响应无效或超量");
    const response = JSON.parse(wire);
    if (
      !response ||
      response.jsonrpc !== "2.0" ||
      response.id !== id ||
      Object.hasOwn(response, "result") === Object.hasOwn(response, "error")
    ) {
      throw new Error("响应 ID 或 JSON-RPC 形状不匹配");
    }
    if (Object.hasOwn(response, "error")) throw new Error("JSON-RPC 协议错误");
    return response.result;
  };
  const initialized = await rpc("initialize", {
    protocolVersion,
    capabilities: {},
    clientInfo: { name: "course-client", version: "1.0.0" },
  });
  if (
    initialized?.protocolVersion !== protocolVersion ||
    !initialized.capabilities?.tools ||
    typeof initialized.capabilities.tools !== "object"
  ) {
    throw new Error("版本或 tools 能力不兼容");
  }
  await exchange(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
  return {
    async listTools() {
      const result = await rpc("tools/list", {});
      // 本课只接受审核过的一项定义；发现不等于自动信任与执行。
      if (result?.nextCursor || JSON.stringify(result?.tools) !== JSON.stringify([noticeTool])) {
        throw new Error("教学工具清单变化，需要重新审核");
      }
      return result.tools;
    },
    async readNotice(args) {
      const result = await rpc("tools/call", { name: noticeTool.name, arguments: args });
      if (
        !result ||
        typeof result.isError !== "boolean" ||
        !Array.isArray(result.content) ||
        result.content.length !== 1 ||
        result.content[0]?.type !== "text" ||
        typeof result.content[0].text !== "string"
      )
        throw new Error("工具结果形状无效");
      if (result.isError) throw new Error("工具执行失败");
      const notice = JSON.parse(result.content[0].text);
      if (
        !notice ||
        notice.id !== args.id ||
        typeof notice.text !== "string" ||
        !notice.text.trim() ||
        notice.text.length > 2_000
      )
        throw new Error("通知结果无效");
      return { id: notice.id, text: notice.text };
    },
  };
}

export async function runMcpAssistant(callModel, client, question = "读取 sky 活动通知") {
  const discovered = await client.listTools(); // 客户端先审核定义，再暴露给模型。
  const toolDefinitions = discovered.map((item) => ({
    type: "function",
    function: {
      name: item.name,
      description: item.description,
      parameters: item.inputSchema,
    },
  }));
  return runToolLoop(callModel, {
    question,
    toolDefinitions,
    execute: async (call) => {
      if (call.function.name !== "read_notice") return { error: "UNKNOWN_TOOL" };
      try {
        return await client.readNotice(JSON.parse(call.function.arguments));
      } catch {
        return { error: "NOTICE_UNAVAILABLE" };
      }
    },
  });
}
