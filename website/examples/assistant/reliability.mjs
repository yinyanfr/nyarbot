import { setTimeout as delay } from "node:timers/promises";

export class ReadFailure extends Error {
  constructor(kind) {
    super("读取失败");
    if (!["transient", "permanent"].includes(kind)) throw new Error("错误分类无效");
    this.kind = kind;
  }
}

// 仅用于只读操作；模型请求仍可能重复计费。operation 必须实际响应 signal。
export async function retryRead(
  operation,
  {
    maxAttempts = 2,
    signal = new AbortController().signal,
    wait = delay,
    random = Math.random,
  } = {},
) {
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 3) {
    throw new Error("读取尝试上限必须在 1—3");
  }
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    signal.throwIfAborted();
    try {
      return { value: await operation({ attempt, signal }), attempts: attempt };
    } catch (error) {
      signal.throwIfAborted();
      if (
        !(error instanceof ReadFailure) ||
        error.kind !== "transient" ||
        attempt === maxAttempts
      ) {
        throw error;
      }
      const jitter = random();
      if (!Number.isFinite(jitter) || jitter < 0 || jitter >= 1) throw new Error("抖动值无效");
      await wait(100 * 2 ** (attempt - 1) + Math.floor(100 * jitter), undefined, { signal });
    }
  }
}
