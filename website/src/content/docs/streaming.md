---
title: 流式输出：看到一部分，不代表已经完成
description: 从字节流到文本增量，处理结束、截断、取消与成功历史，避免把预览当成完整答案。
---

普通调用要等整段回答返回后才展示。长回答让用户等待，能不能边生成边显示？

可以，但这引入两个状态：**已经展示的预览**和**正常完成的回答**。如果显示一半断网，屏幕上有文字，不代表可以把这一轮记成成功。

## 本章要完成的事

能够实现：正确拼接增量，只有完整完成才提交历史；取消后保留失败状态。

## 目标与准备

先掌握[多轮对话](../conversation/)中的成功历史，以及[结构化输出](../structured-output/)中的完成检查。

在 `website/` 运行：

```sh
npm run learn:stream
```

应先看到“未完成预览”，再出现文字，最后提示“生成完成”并保存两条内存消息。离线示例没有人为等待，可能瞬间打印完；分块机制由测试检查，不靠视觉动画证明。

再运行：

```sh
npm run learn:stream -- --cancel
```

它在第一个非空文本增量后主动取消，应显示“生成已取消，成功历史仍为 0 条消息”。在线模式还可以按 Ctrl+C 取消；已显示的字不能从人的记忆里撤回。

## Responses 的增量与完成

使用 OpenAI 配置运行 `npm run learn:stream -- --live`。原始 SSE 中可能看到：

```text
event: response.output_text.delta
data: {"type":"response.output_text.delta","delta":"你好，"}

event: response.output_text.delta
data: {"type":"response.output_text.delta","delta":"小林。"}

event: response.completed
data: {"type":"response.completed","response":{"status":"completed","output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"你好，小林。"}]}]}}
```

这里的分块是示意。只有 response.completed 且最终文本与已拼接预览一致才完成；incomplete、拒绝、失败或提前断流都不提交。Responses 不使用 `[DONE]` 作为本例完成判据。

离线也可以观察该格式：`npm run learn:stream -- --responses`。下文保留 Chat Completions 的对照格式；客户端按 COURSE_PROTOCOL 明确选择解析路径，不把两种结束信号混用。

## 流式改变了什么？

请求增加 `stream: true`。兼容路径使用 Chat Completions 文本 SSE 子集，以下作为主线 Responses 的协议对照：

```text
data: {"choices":[{"index":0,"delta":{"content":"你好，"},"finish_reason":null}]}

data: {"choices":[{"index":0,"delta":{"content":"小林。"},"finish_reason":null}]}

data: {"choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

data: [DONE]

```

SSE（Server-Sent Events）是一种事件流格式；空行分隔事件，`data:` 携带数据。这里的 `[DONE]` 是本协议约定，不是所有流式 API 都有的标记。Responses API 则使用不同的语义事件，例如文本增量、完成与错误。

`delta.content` 是这次新增的内容，不是完整回答，也不保证恰好一个 token、汉字或句子。不要把每一条增量都作为独立 assistant 消息。

## 网络块、事件、文本是三种不同边界

一次 `reader.read()` 拿到的网络字节可能包含：

- 半个 UTF-8 汉字。
- 半条 JSON，或半个事件分隔符。
- 多条 SSE 事件。

因此不能每收到一块就 `JSON.parse()`，也不能把每块字节独立解码后假定文字完整。

教学实现 [`streaming.mjs`](https://github.com/yinyanfr/nyarbot/blob/main/website/examples/assistant/streaming.mjs) 按顺序处理：

```text
字节块 → 增量 UTF-8 解码 → 缓冲到事件边界
      → 解析 data → 检查类型与结束状态 → 文本预览
```

Mock 刻意每七个字节切一次，测试还会每个字节切一次，包括汉字和 CRLF 边界。

这个解析器只支持单候选、文本增量、LF/CRLF 分隔的教学子集，不是通用 SSE 库。不处理流式工具参数、推理字段或用量事件；遇到不支持的形状会明确失败。生产应用通常应优先使用对应 SDK 的完整协议实现。

## 怎样保证“完成后才保存”？

会话层仍使用前面写的 `createConversation()`。只是把普通调用换成流式调用：

```js
const conversation = createConversation(async (messages) => ({
  role: "assistant",
  content: await streamText(messages, showPreview, { signal }),
}));
```

这段是组合方式示意；CLI 中完整实现负责创建适配器、回调与取消信号。`showPreview` 只更新显示，**没有把部分文字写入成功历史**。

Chat Completions 路径的 `streamText()` 必须先收到正常 `stop`，再收到完整 `[DONE]`；Responses 路径等待正常 `response.completed`，才返回拼好的文本。如果连接提前结束、服务拒绝或返回 `length`，就抛出失败；会话因此不提交该用户问题与回答。

本例的状态可以概括为：

```text
待开始 → 生成中 → 已完成（提交完整回合）
             ↘ 已取消（不提交）
             ↘ 失败／截断（不提交）
```

历史只保存在当前进程内存中，“提交”在此不表示写入数据库。

## 取消、超时与重试分别意味着什么？

`AbortController` 允许应用主动终止请求。教学实现同时应用 15 秒期限，取消会停止读取并释放 reader；等待下一块时也能响应取消，而不是必须等服务再发一条消息。

但停止本地等待不证明远端没有处理或计费。超时后重新请求可能生成另一段回答，不能把它无条件拼接在旧预览后面。本例不自动重试；若用户重试，应开始一轮新的生成，清楚标明旧预览未完成。

为避免无限累积，例子限制 SSE 缓冲和最终文本长度；这只是本地保护，不是服务端 token 或消费上限。

## 流式 JSON 能边收到边使用吗？

收到 `{"topic":"观` 时，它还不是完整 JSON。部分字段预览可以改善界面体验，但不应据此执行写库、发送邮件等动作。

简单而可靠的起点是：先拼完、确认正常结束，再解析和校验结构。更复杂的增量解析仍然需要区分“暂时可显示”和“已经通过完整业务检查”。

同样，先展示再审核存在风险：不合适的内容可能已经被用户看见。流式是一种体验与系统设计选择，不是所有场景都应该默认开启。

## 练习

1. 删除预设流里的 `[DONE]`，观察是否仍会记成成功。
2. 把结束原因改成 `length`，确认旧预览未进入历史。
3. 用 `--cancel` 运行，比较预览和保存消息数量。
4. 为一个需要人工审核的应用设计展示策略：立即预览，还是审核后展示？说明取舍。

<details>
<summary>验收标准</summary>

前两项必须失败，不能打印“生成完成”。取消后成功历史仍为零条。测试还验证取消能唤醒挂起的读取，并释放流资源。

这验证的是客户端状态，不证明远端停止了计算。在线验证使用 `npm run learn:stream -- --live`；只有所选服务支持本课协议子集时才适用。

</details>

接下来阅读[完整工具调用](../tool-calling/)。此时再看工具请求与结果回传，它们就是多轮消息中的另一种交互，而不是模型直接运行了函数。

参考：[流式响应的生命周期与风险](https://developers.openai.com/api/docs/guides/streaming-responses)。
