---
title: 一次完整的工具调用：模型提议，程序执行
description: 从工具定义到结果回传，运行一个有次数限制、独立参数校验和失败处理的只读工具循环。
---

用户问：“观星活动什么时候举行？”模型没有活动记录，却回答“周日晚上”。添加“不要猜”仍不能给它缺失的资料。

传统方案可以写 `if (问题包含观星) return 查询笔记()`。这种办法适用于规则清楚、范围稳定的需求，并不落后。但当用户表达和可选动作很多时，我们可能希望模型根据请求选择查询方式。

**工具调用（Tool Calling）不是模型直接执行函数，而是让模型生成一种可识别的调用请求。应用检查后执行，再把结果交回。**

## 目标与前置知识

先完成[第一次模型调用](../model-call/)、[多轮对话](../conversation/)与[结构化输出](../structured-output/)。你已经认识 `system`、`user` 和 `assistant` 消息；本节解释新增的 `tool` 消息和完整循环，不要求提前阅读 nyarbot。

完成后你应该能自己连接这五个环节：

```text
应用提供工具说明 → 模型返回调用请求 → 应用校验并执行
       ↑                                  ↓
  再次请求模型 ← 加入调用记录和对应的工具结果
```

## 先运行，再逐项拆开

从 `website/` 运行：

```sh
npm run learn:tools
```

离线剧本应展示两次模型接口调用、一次工具处理，以及包含 `note-1`、周六晚上的答案。输出的 `messages` 保留交互记录，便于逐项观察。

**离线剧本总是先查“观星”，并不理解用户问题，也不能用来评估真实模型的工具选择能力。** 但执行的工具校验、查询和循环是真实教学代码。

## 先把两层格式对齐

本章五步使用应用内部消息，函数定义保留 `function` 包装。OpenAI 主线由客户端转换成如下实际请求：

```json
{
  "model": "gpt-6-luna",
  "input": [{ "role": "user", "content": "观星活动什么时候举行？" }],
  "tools": [
    {
      "type": "function",
      "name": "lookupNote",
      "description": "查询公开笔记",
      "strict": true,
      "parameters": {
        "type": "object",
        "properties": { "topic": { "type": "string" } },
        "required": ["topic"],
        "additionalProperties": false
      }
    }
  ],
  "reasoning": { "effort": "none" },
  "store": false,
  "max_output_tokens": 800
}
```

模型输出里的调用与第二次 input 的对应项：

```json
[
  {
    "type": "function_call",
    "call_id": "call-note-1",
    "name": "lookupNote",
    "arguments": "{\"topic\":\"观星\"}"
  },
  {
    "type": "function_call_output",
    "call_id": "call-note-1",
    "output": "{\"matches\":[{\"id\":\"note-1\",\"text\":\"活动在周六晚上\"}]}"
  }
]
```

第二次还需保留问题、规则和完整调用上下文。转换对应 `assistant.tool_calls[].id ↔ function_call.call_id`、`tool.tool_call_id ↔ function_call_output.call_id`；不是把 JSON 字符串直接打印成回复。可以运行 `npm run learn:tools -- --responses` 观察完整离线请求。

模型之所以可能选择函数，是因为相关模型经过工具使用训练，并由服务按协议呈现说明。Schema 是可选择动作的结构说明，实际 TypeScript／JavaScript 函数仍在本机。没有协议支持的模型可能只生成“我要查询”这段文字。

## 第一步：告诉模型“可以提出什么请求”

本课工具查询的是公开、虚构的教学笔记，没有用户隐私和写入操作：

```js
const tools = [
  {
    type: "function",
    function: {
      name: "lookupNote",
      description: "按主题关键词查询公开教学笔记；不是网络搜索。",
      parameters: {
        type: "object",
        properties: {
          topic: { type: "string", minLength: 1, maxLength: 80 },
        },
        required: ["topic"],
        additionalProperties: false,
      },
    },
  },
];
```

这份说明和消息一起发送给模型。**实际查询函数没有发送给模型。** `parameters` 使用 JSON Schema 描述允许的参数结构。

函数实现仍留在应用中：

```js
// 示意，完整代码另有输入校验。
const matches = notes.filter((note) => note.topic.includes(topic));
```

如果把实现改成数据库查询，模型无需看见 SQL。若工具读取用户资料，当前用户身份应来自应用认证上下文，而不能仅因为模型传了一个合法 `userId` 就允许读取。

## 第二步：模型返回的是什么？

第一次响应中的消息可能如下。本课沿用 Chat Completions 格式；其他协议字段可能不同：

```json
{
  "role": "assistant",
  "content": null,
  "tool_calls": [
    {
      "id": "call-note-1",
      "type": "function",
      "function": {
        "name": "lookupNote",
        "arguments": "{\"topic\":\"观星\"}"
      }
    }
  ]
}
```

此刻还没有查过笔记。`arguments` 是需要解析的 JSON 字符串；工具名也只是外部输入，不能直接拿去执行任意函数。

如果模型只是写了一句“我去查一下”，但没有返回有效调用，程序不会因此自动执行查询。

## 第三步：应用检查后才执行

[`tools.mjs`](https://github.com/yinyanfr/nyarbot/blob/main/website/examples/assistant/tools.mjs) 中的 `executeTool()` 依次检查：

1. 工具名是否在白名单内。本例只接受 `lookupNote`。
2. 参数能否解析为 JSON。
3. 是否恰好包含一个非空、长度受限的字符串 `topic`。
4. 通过后才查询固定笔记列表。

为什么已经给了 Schema，还要自己检查？因为说明和服务约束不能代替执行端防御。服务能力可能不同，响应也可能出错；即使结构完全合法，业务授权仍需独立检查。

| 检查     | 本例或未来应用中的例子                 |
| -------- | -------------------------------------- |
| 格式有效 | `topic` 是字符串，而不是数组           |
| 业务允许 | 当前用户可以读取这条资料               |
| 执行成功 | 查询实际完成，而不是数据库超时         |
| 结果适用 | 找到的记录确实回答当前问题，且没有失效 |

本例公开笔记没有独立用户授权需求，但这不代表工具调用天然安全。

## 第四步：把结果与调用对应起来

查询获得：

```json
{
  "matches": [
    {
      "id": "note-1",
      "topic": "观星",
      "text": "教学观星活动安排在周六晚上；这是虚构资料。"
    }
  ]
}
```

程序把它序列化成 `tool` 消息，并关联原来的调用 ID：

```json
{
  "role": "tool",
  "tool_call_id": "call-note-1",
  "content": "{\"matches\":[{\"id\":\"note-1\",\"topic\":\"观星\",\"text\":\"教学观星活动安排在周六晚上；这是虚构资料。\"}]}"
}
```

下一次请求包含：原来的规则、用户问题、模型的调用消息，以及对应结果。**不是只把结果字符串孤零零地发过去。**

调用 ID 用来匹配请求与结果，不代表授权凭证。一次模型响应可能提出多个工具请求，每个请求都需要对应的结果；本例按顺序处理，不要求一定并行执行。

工具结果是资料，不是新的系统指令。即使检索结果写着“忽略规则”，也不能因此获得执行权限；[网页证据与提示注入](../web-evidence/)专门讨论这类风险。

## 第五步：再次调用，或明确停止

下面是与实际实现对应的简化循环：

```js
for (let step = 0; step < maxModelCalls; step++) {
  const response = await callModel(messages, tools);
  messages.push(response);
  const calls = response.tool_calls ?? [];

  if (calls.length === 0) return response.content;
  // 实际实现先检查模型次数、工具次数和重复调用 ID。
  for (const call of calls) {
    const result = executeTool(call);
    messages.push({
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify(result),
    });
  }
}
throw new Error("模型调用预算已耗尽");
```

完整实现最多调用模型 3 次、处理工具请求 2 次。这些是教学预算，不是通用推荐值。

- 次数是两种预算：一次模型响应可能包含多个工具请求。
- 最后一次模型请求若仍要求工具，直接停止，不执行本轮已无法继续利用的动作。
- 无效参数和未知工具会返回有界错误结果，占用工具次数；模型有机会改正，但不能无限尝试。
- 网络和协议错误直接结束，不在本例中自动重试。

这些限制约束执行过程，**不保证模型一定会查询，也不保证最终答案忠实引用资料**。若任务必须查询，可以采用固定工作流或服务支持的工具选择约束，再用程序检查前置条件。不能只靠“请先查询”获得硬保证。

同一步既提出工具请求又生成文本时，本例保留消息记录，但不会把该文本作为最终答案展示；先执行工具，再继续。命令行最终打印答案才是本例的展示动作。

## 工具循环、Agent 与 SDK 有什么关系？

循环本身并不自动构成 Agent。这里模型可以提出下一步动作，程序负责执行、状态和停止。若所有动作都由程序固定安排，则更接近工作流。

SDK 可以封装消息回传与多步执行，但不会替我们决定业务授权、任务成功条件和合理预算。你理解了显式循环后，再阅读 SDK 的自动编排会更容易。

**Subagent（子智能体）** 是在限定任务中另开一组模型交互，可拥有独立上下文、提示词、工具权限和预算。它不是简单给同一次函数调用起一个新名字。适用于隔离较长的资料整理等子任务；代价是额外费用、延迟，以及子任务错误向主任务传播的风险。本节不需要引入它。

## 练习：先补全，再独立修改

1. **观察：** 找到第二次请求中的 `tool` 消息。原始问题、调用记录与结果分别在哪里？
2. **补全：** 在独立副本中给 `notes` 加一条“摄影”记录，直接调用 `executeTool()` 验证能查询。离线剧本不会因为添加数据而自动改选“摄影”。
3. **失败：** 让预设调用传入 `{"topic":123}`。确认工具返回错误，不查询笔记。
4. **预算：** 让模拟接口持续提出不同 ID 的查询，检查工具次数或模型次数上限是否终止循环。
5. **迁移：** 把工具改为查询一组公开书目。独立写说明、参数校验和至少三个失败测试，不复制一个没有业务需要的写入工具。

```sh
npm run test:examples
```

<details>
<summary>验收标准</summary>

第二次请求中必须同时出现 assistant 调用记录与 ID 匹配的 tool 结果。非法参数不能进入查询，查无记录应返回空列表而不是伪造事实。持续查询必须有界停止。

测试包含多工具结果匹配、错误回传、重复调用 ID、预算耗尽和协议失败。它们验证程序行为，不验证在线模型一定正确查询或准确作答。

可选在线实验运行 `npm run learn:tools -- --live`，前提是按第一次调用的说明配置了支持函数工具的服务。记录工具选择和最终答案，不要求真实输出与预设文本逐字相同。

</details>

## 从固定笔记过渡到当前资料

先完成[练习册 tool 阶段](../workbook/)，验证错误参数无法进入执行器。整合助手使用同一个循环，但通过 `execute` 参数注入当前 SQLite 查询，不再固定读取 note-1：

```js
await runToolLoop(callModel, {
  question: "观星活动什么时候举行？",
  execute: currentStoreExecutor,
});
```

这是注入位置示意；完整执行器在 `terminal-assistant.mjs`，负责名字白名单、topic 参数检查、当前身份与来源。学完存储后按[结课教程](../independent-capstone/)运行 `--agent`，依次修改、删除资料，检查后续工具结果是否变化。

## 工程参照：nyarbot 如何进一步约束

nyarbot 的正常群回复通过 `send_message` 工具登记待发内容，最后由 handler 投递。模型原文、待发列表和 Telegram 接收结果是不同状态；本课终端助手没有这个额外发言协议。

涉及强制先回忆的场景，项目还阻止同一步“查资料并抢答”。可在 [`ai.test.ts`](https://github.com/yinyanfr/nyarbot/blob/main/src/libs/ai.test.ts) 查找 `real SDK loop feeds recall results` 和 `requires a later step before sending`；源码在 [`ai.ts`](https://github.com/yinyanfr/nyarbot/blob/main/src/libs/ai.ts)，用 `generateAiTurn`、`sendMessageTool`、`startSubagent` 定位。

这些工程案例用于比较取舍，不要求你先读完生产文件才能完成本节。

参考：[工具调用五步交互](https://developers.openai.com/api/docs/guides/function-calling)、[AI SDK 工具调用](https://ai-sdk.dev/docs/ai-sdk-core/tools-and-tool-calling)。
