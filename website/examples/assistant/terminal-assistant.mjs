import { randomUUID } from "node:crypto";
import { openMemory } from "./memory.mjs";
import { openActions, dispatchAction } from "./actions.mjs";
import { createConversation } from "./conversation.mjs";
import { buildContext } from "./context.mjs";
import { answerFromEvidence } from "./retrieval.mjs";
import { createTrace } from "./telemetry.mjs";
import { evaluateActivities, fixtureActivityAnswer } from "./evaluation.mjs";

export const terminalHelp = [
  "直接输入问题；如：观星活动什么时候举行？",
  '/add {"id":"n1","topic":"观星","text":"观星活动在周六。"}',
  '/revise {"id":"n1","revision":1,"topic":"观星","text":"观星活动已取消。"}',
  "/list | /find 观星 | /forget n1",
  "/propose 通知正文 | /approve 动作ID 摘要 | /send 动作ID",
  "/status 动作ID | /reject 动作ID",
  "/trace | /evaluate（固定输出评分，不调用真实模型）| /reset | /help | /quit",
];

// 固定 Workflow；本地操作者是可信教学身份，不是远程认证方案。
export function openTerminalAssistant({
  memoryPath = ":memory:",
  actionsPath = ":memory:",
  callModel,
  send = async () => ({ id: `fixture-${randomUUID()}` }),
} = {}) {
  const memory = openMemory(memoryPath);
  let actions;
  try {
    actions = openActions(actionsPath, {
      authorize: ({ owner, target }) => owner === "local-learner" && target === "draft-board",
    });
  } catch (error) {
    memory.close();
    throw error;
  }
  const scope = memory.forOwner("local-learner");
  const actionScope = actions.forOwner("local-learner");
  let trace;
  let conversation;
  let busy = false;
  let requests = 0;
  const reset = () => {
    conversation = createConversation(
      async (messages) => {
        const turn = trace.start("turn");
        try {
          const question = messages.at(-1).content;
          const retrieval = trace.start("retrieval", turn.spanId);
          const results = find({ query: question }).map((record) => ({ record }));
          retrieval.end();
          const previous = messages.slice(1, -1);
          const turns = [];
          for (let i = 0; i < previous.length; i += 2) turns.push(previous.slice(i, i + 2));
          const result = await answerFromEvidence(
            async (context) => {
              const model = trace.start("model", turn.spanId);
              try {
                if (++requests > 12) throw new Error("本次进程的模型请求预算已耗尽");
                const answer = callModel
                  ? await callModel(context)
                  : {
                      role: "assistant",
                      content: context
                        .filter(
                          (item) => item.role === "user" && item.content.startsWith('{"kind":'),
                        )
                        .map((item) => JSON.parse(item.content))
                        .filter((item) => item.kind === "retrieved_evidence")
                        .map(
                          (item) => `固定摘录：${item.value} [${item.sourceId}@${item.revision}]`,
                        )
                        .join("\n"),
                    };
                if (
                  answer?.role !== "assistant" ||
                  typeof answer.content !== "string" ||
                  !answer.content.trim() ||
                  answer.content.length > 2_000 ||
                  answer.tool_calls?.length
                )
                  throw new Error("只接受不超过 2000 字符的完整文本回答");
                model.end();
                return answer;
              } catch (error) {
                model.end({ status: "error" });
                throw error;
              }
            },
            question,
            results,
            (input) => buildContext({ ...input, turns }),
          );
          turn.end();
          return { role: "assistant", content: result.text };
        } catch (error) {
          turn.end({ status: "error" });
          throw error;
        }
      },
      { maxTurns: 8 },
    );
  };
  // 应用层只读工具：身份由闭包绑定，不接受 owner 参数；不是语义检索。
  function find(input) {
    if (
      !input ||
      Object.keys(input).join(",") !== "query" ||
      typeof input.query !== "string" ||
      !input.query.trim() ||
      input.query.length > 1_000
    )
      throw new Error("检索只接受 1—1000 字符的 query");
    const query = input.query.trim();
    return scope
      .list()
      .filter(
        (record) =>
          record.value.includes(query) ||
          record.topic.includes(query) ||
          query.includes(record.topic),
      )
      .slice(0, 3);
  }
  function write(raw, revise) {
    const input = JSON.parse(raw);
    const keys = revise ? "id,revision,text,topic" : "id,text,topic";
    if (!input || Object.keys(input).sort().join(",") !== keys) throw new Error("资料字段不符");
    const sourceId = randomUUID();
    scope.addSource({ id: sourceId, text: input.text });
    try {
      const fact = {
        id: input.id,
        topic: input.topic,
        value: input.text,
        sourceId,
        quote: input.text,
      };
      const result = revise
        ? scope.revise({ ...fact, expectedRevision: input.revision })
        : scope.remember(fact);
      reset(); // 资料变更使旧会话失效，不能继续从旧回答带回已删除事实。
      return result;
    } catch (error) {
      scope.removeSource(sourceId);
      throw error;
    }
  }
  reset();
  return {
    async handle(line) {
      if (typeof line !== "string" || !line.trim() || line.length > 1_000)
        throw new Error("输入必须是 1—1000 字符");
      if (busy) throw new Error("已有命令正在运行");
      busy = true;
      try {
        const match = /^(\S+)(?:\s+([\s\S]*))?$/.exec(line.trim());
        const [, command, rest = ""] = match;
        const args = rest.split(/\s+/);
        switch (command) {
          case "/help":
            return terminalHelp;
          case "/list":
            return scope.list();
          case "/find":
            return find({ query: rest });
          case "/add":
            return write(rest, false);
          case "/revise":
            return write(rest, true);
          case "/forget": {
            const record = scope.list().find((item) => item.id === rest);
            if (!record) throw new Error("资料不存在");
            scope.removeSource(record.sourceId);
            reset();
            return { forgotten: rest, historyCleared: true };
          }
          case "/reset":
            reset();
            return { historyCleared: true };
          case "/propose":
            return actionScope.propose({ target: "draft-board", text: rest });
          case "/approve":
            if (args.length !== 2) throw new Error("需要动作 ID 与内容摘要");
            return actionScope.approve(args[0], args[1]);
          case "/reject":
            return actionScope.reject(rest);
          case "/status":
            return actionScope.get(rest);
          case "/send": {
            trace = createTrace();
            const delivery = trace.start("delivery");
            try {
              const result = await dispatchAction(actionScope, rest, send);
              delivery.end({ status: result.state === "succeeded" ? "ok" : "unknown" });
              return { ...result, simulated: true };
            } catch (error) {
              delivery.end({ status: "error" });
              throw error;
            }
          }
          case "/trace":
            return trace?.snapshot() ?? [];
          case "/evaluate":
            return evaluateActivities(fixtureActivityAnswer);
          default:
            if (command.startsWith("/")) throw new Error("未知命令，输入 /help");
            trace = createTrace();
            return await conversation.ask(line.trim());
        }
      } finally {
        busy = false;
      }
    },
    close() {
      actions.close();
      memory.close();
    },
  };
}
