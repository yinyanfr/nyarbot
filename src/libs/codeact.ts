import { request } from "node:http";
import config from "../configs/env.js";

export interface CodeActResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  truncated: boolean;
}

export function createCodeActSession(socketPath = config.codeactSocketPath) {
  let sessionId: string | undefined;
  let calls = 0;
  let busy = false;
  let closed = false;
  let creating: Promise<void> | undefined;
  async function call(body: object, signal?: AbortSignal): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          socketPath,
          path: "/",
          method: "POST",
          signal: signal ?? AbortSignal.timeout(35_000),
          headers: { "content-type": "application/json" },
        },
        (res) => {
          let text = "";
          res.on("data", (chunk: Buffer) => {
            text += chunk.toString();
            if (text.length > 100_000) req.destroy(new Error("沙盒响应过大"));
          });
          res.on("end", () => {
            try {
              const data = JSON.parse(text) as Record<string, unknown>;
              if (res.statusCode !== 200) reject(new Error(String(data.error ?? "沙盒不可用")));
              else resolve(data);
            } catch (err) {
              reject(err);
            }
          });
          res.on("error", reject);
        },
      );
      req.on("error", reject);
      req.end(JSON.stringify(body));
    });
  }
  return {
    async execute(command: string, signal?: AbortSignal): Promise<CodeActResult> {
      signal?.throwIfAborted();
      if (!socketPath) throw new Error("CodeAct 未配置隔离执行代理");
      if (closed || busy) throw new Error("沙盒已关闭或正在执行，请串行调用");
      if (++calls > 4) throw new Error("本轮最多执行 4 次");
      busy = true;
      try {
        if (!sessionId) {
          // Creation has its own timeout: even if the turn is cancelled, retain the ID
          // so finally can destroy it. The broker also enforces a hard session TTL.
          creating = call({ action: "create" }).then((created) => {
            sessionId = String(created.id);
          });
          await creating;
        }
        signal?.throwIfAborted();
        if (closed) throw new Error("沙盒已关闭");
        return (await call(
          { action: "execute", id: sessionId, command },
          signal,
        )) as unknown as CodeActResult;
      } finally {
        busy = false;
      }
    },
    async close(): Promise<void> {
      closed = true;
      await creating?.catch(() => undefined);
      if (sessionId) await call({ action: "destroy", id: sessionId }, AbortSignal.timeout(10_000));
    },
  };
}
