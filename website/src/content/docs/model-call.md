---
title: 第一次模型调用：看清完整请求与返回
description: 先观察 Responses 的离线请求，再配置 OpenAI，独立完成 HTTP 调用并对照 SDK。
---

模型服务是 HTTP API，你可以先用 `fetch()` 调用它。这里要求**能够实现**：发送一个明确问题，检查返回是否正常完成，再把答案展示出来。

前置：[模型基础](../ai-basics/)。环境见[准备练习](../practice/)，从 `website/` 运行：

```sh
npm run learn:responses
```

它会打印离线实际请求正文，以及无密钥预设响应。模拟接口没有运行模型；它使用与真实 Responses 适配器相同的数据格式，方便我们先观察协议。

## 从 HTTP 看一次调用

OpenAI 主线使用 Responses API。以下密钥与模型是配置位置，不应把真实密钥写进示例文件：

```http
POST /v1/responses HTTP/1.1
Host: api.openai.com
Authorization: Bearer 你的API密钥
Content-Type: application/json

{
  "model": "gpt-6-luna",
  "input": [
    { "role": "developer", "content": "你是简洁的学习助手。" },
    { "role": "user", "content": "请用一句话介绍你能怎样帮助我学习。" }
  ],
  "store": false,
  "reasoning": { "effort": "none" },
  "max_output_tokens": 800
}
```

`model` 选择服务加载的模型，不上传权重。developer 表达应用行为要求，user 提供问题；角色不是操作系统权限。`store: false` 不使用该接口的响应存储，但仍需核对服务数据政策。基础练习关闭额外 reasoning，留出有界输出预算。

没有 SQLite、文件目录或其他聊天历史。服务不会自动读取本机资料。

## 返回不是裸字符串

精简响应如下，省略 ID、用量和其他服务字段：

```json
{
  "status": "completed",
  "output": [
    {
      "type": "message",
      "role": "assistant",
      "content": [{ "type": "output_text", "text": "你好，我可以帮助你整理学习资料。" }]
    }
  ]
}
```

先检查 HTTP，再检查整体状态和输出类型。响应也可能包含工具请求、拒绝或 incomplete；不能把 `output[0]` 永远当成答案。SDK 中的 `output_text` 便捷属性与原始 HTTP 的 `output` 数组也要分清。

## 亲手写一个可运行版本

按[服务配置](../provider-setup/)设置好环境变量后，在自己的 `website/` 练习副本新建 `first-call.mjs`：

```js
const { COURSE_ENDPOINT: endpoint, COURSE_API_KEY: apiKey, COURSE_MODEL: model } = process.env;
if (!endpoint || !apiKey || !model) throw new Error("先配置端点、密钥与模型");
const response = await fetch(endpoint, {
  method: "POST",
  headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    model,
    input: [{ role: "user", content: "请用一句话介绍你能怎样帮助我学习。" }],
    store: false,
    reasoning: { effort: "none" },
    max_output_tokens: 800,
  }),
  redirect: "error",
  signal: AbortSignal.timeout(15_000),
});
if (!response.ok) throw new Error(`HTTP ${response.status}`);
const data = await response.json();
if (data.status !== "completed" || !Array.isArray(data.output)) throw new Error("请求未完整完成");
const parts = data.output.flatMap((item) => (item.type === "message" ? item.content : []));
if (!parts.length || parts.some((part) => part.type !== "output_text"))
  throw new Error("未得到纯文本回答");
const text = parts.map((part) => part.text).join("");
if (!text.trim()) throw new Error("回答为空");
console.log(text);
```

运行 `node first-call.mjs`。这段只支持明确的纯文本响应，不是通用客户端。课程后续使用 `client.mjs`、`responses.mjs` 和 `errors.mjs`，进一步处理协议转换与脱敏错误；不需要一开始通读全部代码。

模型返回数据，`console.log` 才让你看见。未来接聊天平台，还要单独验证发送结果。

## 真实调用与配置排查

完整 OpenAI 配置见[服务配置对照](../provider-setup/)，然后运行：

```sh
npm run learn:single -- --live
```

应先看到在线实验提示，再得到文本；不会要求逐字等于离线剧本。每次期限 15 秒，不自动重试；超时不证明远端未处理或未计费。

AUTH 先查密钥与项目权限；RATE_LIMIT 查额度与频率；PROTOCOL 查协议和模型支持；INCOMPLETE 查输出预算。具体步骤见[错误排查](../provider-setup/#错误排查)。课程不会把供应商原始正文直接打印到终端。

## 为什么保留应用内部消息格式？

后续示例使用 `{role, content}` 表示应用消息，以 system 表示应用规则。客户端将它转换为 Responses 的 developer，把工具请求与结果转换为 Items。业务代码不需要同时处理两套 wire shape（实际传输格式）。

未设置 `COURSE_PROTOCOL` 时仍使用旧的 Chat Completions 兼容模式。其输入是 `messages`，返回是 `choices[0].message`，结束原因是 `finish_reason`。协议字段对照见[配置手册](../provider-setup/)，主课先沿 Responses 学完一次完整链路。

## SDK 省掉什么？

学会 HTTP 后，可以使用 SDK 管理协议与类型。下面是完整的 **AI SDK 对照文件**，需要在独立练习目录安装 `ai` 与 `@ai-sdk/openai`，不属于无依赖脚本：

```sh
mkdir sdk-practice
cd sdk-practice
npm init -y
npm install ai @ai-sdk/openai
```

新建 `answer.mjs`，沿用已经设置的课程密钥：

```js
import { generateText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
const openai = createOpenAI({ apiKey: process.env.COURSE_API_KEY });
const result = await generateText({
  model: openai.responses("gpt-6-luna"),
  prompt: "请用一句话介绍你能怎样帮助我学习。",
  providerOptions: { openai: { reasoningEffort: "none", store: false } },
  maxOutputTokens: 800,
  maxRetries: 0,
  abortSignal: AbortSignal.timeout(15_000),
});
console.log(result.text);
```

运行 `node answer.mjs`。适配器替你序列化请求、解释返回和暴露结果字段；它不会自动决定记忆内容、业务权限和成功标准。SDK 选项见 [OpenAI 提供商文档](https://ai-sdk.dev/providers/ai-sdk-providers/openai)。

## 练习与参考答案

1. 预测：HTTP 200、`status: incomplete`，能否打印成正常答案？
2. 在自己的纯文本脚本中增加 developer 消息，说明请求增加了什么。
3. 让模拟响应返回空 output，确认命令失败，而非显示“完成”。
4. 换成一个你自己的问题，在线记录输入、结果、模型和日期；没有在线条件则写出预期验收标准。

<details>
<summary>验收标准</summary>

第一题不能，HTTP 成功与生成完成是两个条件。第二题增加任务要求，不代表修改参数。第三题必须明确失败。第四题检查任务是否满足，不检查与预设答案逐字相同。保留自己的小文件，下一单元在它上面增加历史。

</details>

参考：[Responses 迁移](https://developers.openai.com/api/docs/guides/migrate-to-responses)、[文本生成](https://ai-sdk.dev/docs/ai-sdk-core/generating-text)。
