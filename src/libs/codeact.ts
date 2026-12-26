import { request } from "node:http";
import config from "../configs/env.js";
import { IMAGE_MAX_BYTES, IMAGE_RESPONSE_LIMIT } from "./image-limits.js";
import {
  CODEACT_MAX_CALLS,
  CODEACT_REQUEST_TIMEOUT_MS,
  TELEGRAM_FILE_MAX_BYTES,
} from "./codeact-limits.js";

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
          signal: signal
            ? AbortSignal.any([signal, AbortSignal.timeout(CODEACT_REQUEST_TIMEOUT_MS)])
            : AbortSignal.timeout(CODEACT_REQUEST_TIMEOUT_MS),
          headers: { "content-type": "application/json" },
        },
        (res) => {
          let text = "";
          res.on("data", (chunk: Buffer) => {
            text += chunk.toString();
            const limit =
              "action" in body && body.action === "exportImage" ? IMAGE_RESPONSE_LIMIT : 100_000;
            if (text.length > limit) req.destroy(new Error("沙盒响应过大"));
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
  async function perform(body: object, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (!socketPath) throw new Error("CodeAct 未配置隔离执行代理");
    if (closed || busy) throw new Error("沙盒已关闭或正在执行，请串行调用");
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
      return await call({ ...body, id: sessionId }, signal);
    } finally {
      busy = false;
    }
  }
  return {
    async execute(command: string, signal?: AbortSignal): Promise<CodeActResult> {
      signal?.throwIfAborted();
      if (closed || busy) throw new Error("沙盒已关闭或正在执行，请串行调用");
      if (++calls > CODEACT_MAX_CALLS) throw new Error(`本轮最多执行 ${CODEACT_MAX_CALLS} 次`);
      return (await perform({ action: "execute", command }, signal)) as unknown as CodeActResult;
    },
    async importFile(bytes: Buffer, signal?: AbortSignal): Promise<string> {
      if (bytes.length > TELEGRAM_FILE_MAX_BYTES) throw new Error("附件超过 20 MiB 限制");
      const result = await perform({ action: "import", data: bytes.toString("base64") }, signal);
      if (
        typeof result.path !== "string" ||
        !/^\/work\/attachment-[a-f0-9-]{36}$/.test(result.path)
      )
        throw new Error("无效附件路径");
      return result.path;
    },
    async exportImage(path: string, signal?: AbortSignal): Promise<Buffer> {
      const result = await perform({ action: "exportImage", path }, signal);
      if (typeof result.data !== "string") throw new Error("无效图片响应");
      const bytes = Buffer.from(result.data, "base64");
      if (bytes.length > IMAGE_MAX_BYTES || bytes.toString("base64") !== result.data)
        throw new Error("无效图片响应");
      return bytes;
    },
    async close(): Promise<void> {
      closed = true;
      await creating?.catch(() => undefined);
      if (sessionId) await call({ action: "destroy", id: sessionId }, AbortSignal.timeout(10_000));
    },
  };
}
