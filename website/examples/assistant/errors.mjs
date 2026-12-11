export class CourseError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

// 只输出自有代码，不输出供应商正文、URL、凭据或任意异常 message。
export function describeError(error) {
  const code =
    error?.name === "TimeoutError"
      ? "TIMEOUT"
      : error?.name === "AbortError"
        ? "CANCELLED"
        : error instanceof CourseError
          ? error.code
          : "PROTOCOL";
  const advice = {
    CONFIG: "检查协议、完整 HTTPS 端点、模型 ID 和密钥配置。",
    AUTH: "密钥无效或权限不足，检查 API 项目和模型访问权限。",
    RATE_LIMIT: "遇到限流或额度限制，检查服务控制台；本例不自动重试。",
    HTTP: "服务请求失败，检查服务可用性与参数支持。",
    NETWORK: "连接失败，检查网络与服务地址。",
    PROTOCOL: "响应或输入不符合本例约定，检查协议、模型能力和字段。",
    REFUSAL: "服务拒绝本次请求，不能将拒绝当作正常答案。",
    INCOMPLETE: "输出未完成，检查输出预算；部分文本不提交为成功历史。",
    TIMEOUT: "请求超时；远端可能已经处理或计费。",
    CANCELLED: "请求已取消，不开始重试。",
  };
  return `[${code}] ${advice[code] ?? advice.PROTOCOL} 排查：/nyarbot/provider-setup/#错误排查`;
}

export function onlineConfig(env = process.env) {
  return {
    endpoint: env.COURSE_ENDPOINT,
    apiKey: env.COURSE_API_KEY,
    model: env.COURSE_MODEL,
    protocol: env.COURSE_PROTOCOL ?? "chat-completions",
  };
}
