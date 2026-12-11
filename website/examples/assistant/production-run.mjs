import { mkdtempSync, existsSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openActions, dispatchAction } from "./actions.mjs";
import { ReadFailure, retryRead } from "./reliability.mjs";
import { createTrace } from "./telemetry.mjs";
import {
  activityFormat,
  evaluationMessages,
  fixtureActivityAnswer,
  evaluateActivities,
} from "./evaluation.mjs";
import { createClient } from "./client.mjs";

const [stage, ...flags] = process.argv.slice(2);
if (
  !["reliability", "approvals", "evaluation", "trace"].includes(stage) ||
  flags.some((flag) => flag !== "--live") ||
  flags.length > 1 ||
  (flags.length && stage !== "evaluation")
) {
  throw new Error(
    "用法：node production-run.mjs reliability|approvals|evaluation|trace；仅 evaluation 支持 --live",
  );
}
const live = flags.includes("--live");
console.log(
  live
    ? "在线评估：四条虚构通知，最多四次模型请求，可能计费；不自动重试。"
    : "离线练习：固定故障与评分样本，不联网、不读取真实密钥；不代表模型质量或真实发布。",
);
let store;
let directory;
let path;
try {
  let result;
  if (stage === "reliability") {
    const waits = [];
    result = {
      read: await retryRead(
        async ({ attempt }) => {
          if (attempt === 1) throw new ReadFailure("transient");
          return "第二次读取成功";
        },
        {
          wait: async (ms) => {
            waits.push(ms);
          },
          random: () => 0.25,
        },
      ),
      plannedWaitMs: waits,
    };
  } else if (stage === "approvals") {
    directory = mkdtempSync(join(tmpdir(), "cat-course-actions-"));
    path = join(directory, "actions.sqlite");
    const options = {
      authorize: ({ owner, target }) => owner === "learner-1" && target === "draft-board",
    };
    store = openActions(path, options);
    let scope = store.forOwner("learner-1");
    const proposal = scope.propose({ target: "draft-board", text: "虚构通知：观星活动在周六。" });
    scope.approve(proposal.id, proposal.digest); // 模拟受信任审批界面，不来自模型。
    let sends = 0;
    const unknown = await dispatchAction(scope, proposal.id, async () => {
      sends++;
      throw new Error("模拟发送已被接受，但回执丢失");
    });
    store.close();
    store = undefined;
    store = openActions(path, options);
    scope = store.forOwner("learner-1");
    const afterReopen = scope.get(proposal.id).state;
    let blocked = false;
    try {
      await dispatchAction(scope, proposal.id, async () => {
        sends++;
        return { id: "duplicate" };
      });
    } catch {
      blocked = true;
    }
    // 仅模拟人工已在外部核对到原回执；真实程序不能凭猜测确认。
    const reconciled = scope.confirmDelivered(proposal.id, "fixture-verified-receipt");
    result = {
      beforeReopen: unknown.state,
      afterReopen,
      blockedResend: blocked,
      sends,
      afterTrustedReconciliation: reconciled.state,
    };
  } else if (stage === "evaluation") {
    const call = live
      ? createClient({
          endpoint: process.env.COURSE_ENDPOINT,
          apiKey: process.env.COURSE_API_KEY,
          model: process.env.COURSE_MODEL,
        })
      : undefined;
    result = {
      mode: live ? "live" : "fixture",
      model: live ? process.env.COURSE_MODEL : "scripted-fixture-v1",
      ...(await evaluateActivities(
        live
          ? async (input) =>
              (await call(evaluationMessages(input), [], { responseFormat: activityFormat }))
                .content
          : fixtureActivityAnswer,
      )),
    };
    if (live && result.passed !== result.total) process.exitCode = 2;
  } else {
    let tick = 0;
    const trace = createTrace({ clock: () => tick });
    const turn = trace.start("turn");
    const retrieval = trace.start("retrieval", turn.spanId);
    tick += 5;
    retrieval.end();
    const model = trace.start("model", turn.spanId);
    tick += 20;
    model.end({
      inputTokens: 120,
      outputTokens: 30,
      apiKey: "must-not-log",
      prompt: "private-input",
    });
    const delivery = trace.start("delivery", turn.spanId);
    tick += 10;
    delivery.end({ status: "unknown", responseBody: "private-provider-error" });
    turn.end({ status: "unknown" });
    result = { clock: "fixture-ms", spans: trace.snapshot() };
  }
  console.log(JSON.stringify(result, null, 2));
} catch {
  console.error("练习未完成：检查配置、状态与预算；不会输出原始服务错误或自动重发。");
  process.exitCode = 1;
} finally {
  if (store) store.close();
  if (path && existsSync(path)) unlinkSync(path);
  if (directory) rmdirSync(directory);
}
