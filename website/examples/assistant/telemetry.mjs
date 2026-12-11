import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

// 有界内存追踪，字段白名单；不是 OpenTelemetry exporter 或持久审计系统。
export function createTrace({ clock = () => performance.now() } = {}) {
  const traceId = randomUUID();
  const spans = new Map();
  const stages = ["turn", "retrieval", "model", "tool", "approval", "delivery"];
  return {
    traceId,
    start(stage, parentId = null) {
      if (
        !stages.includes(stage) ||
        spans.size >= 32 ||
        (parentId !== null && !spans.has(parentId))
      ) {
        throw new Error("阶段、父跨度或追踪预算无效");
      }
      const started = clock();
      if (!Number.isFinite(started)) throw new Error("时钟无效");
      const spanId = randomUUID();
      const span = { traceId, spanId, parentId, stage, status: "running" };
      spans.set(spanId, span);
      return {
        spanId,
        end({ status = "ok", inputTokens, outputTokens } = {}) {
          if (span.status !== "running" || !["ok", "error", "unknown"].includes(status)) {
            throw new Error("跨度结束状态无效");
          }
          for (const value of [inputTokens, outputTokens]) {
            if (value !== undefined && (!Number.isSafeInteger(value) || value < 0))
              throw new Error("用量无效");
          }
          const durationMs = clock() - started;
          if (!Number.isFinite(durationMs) || durationMs < 0) throw new Error("耗时无效");
          Object.assign(
            span,
            { status, durationMs },
            inputTokens === undefined ? {} : { inputTokens },
            outputTokens === undefined ? {} : { outputTokens },
          );
        },
      };
    },
    snapshot() {
      return structuredClone([...spans.values()]);
    },
  };
}
