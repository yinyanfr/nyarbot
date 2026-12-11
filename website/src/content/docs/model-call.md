---
title: 第一次模型调用：从 HTTP 到 SDK
description: 运行无密钥示例，观察完整请求与响应，再按需接入真实服务，理解 SDK 封装了什么。
---

你可能会问：“既然模型服务就是 HTTP API，我直接 `fetch()` 不就行了吗？”

**可以。** 先直接调用一次，恰好能看清 SDK 替我们做了什么。我们暂时不接 Telegram、不保存长期记忆，也不让模型执行工具。

## 目标与准备

前置知识：[模型基础](../ai-basics/)、JavaScript 的 `async/await` 和 HTTP。用 Node.js 24.19.0 或更新版本，在仓库的 `website/` 目录运行：

```sh
npm run learn:single
```

示例本身没有外部依赖；已有仓库即可运行，不需要先安装机器人依赖。没有 npm 时也可以运行：

```sh
node examples/assistant/run.mjs single
```

应看到“离线练习”以及“这是无密钥预设响应”。**这不是模型在本地运行，而是模拟接口返回固定内容。** 它让我们先验证请求构造和响应处理。

环境准备与项目目录见[教学项目](../practice/)。

## 一次请求究竟发送什么？

本课选用 **Chat Completions 格式的一个文本／函数工具子集**来观察协议。它是一种具体接口，不是所有模型的统一格式，也不是所有新模型都支持它。Responses API、其他厂商原生 API，以及服务托管会话的形式可能不同。

请求示意如下，`你选择的模型ID` 是占位符：

```http
POST /chat/completions HTTP/1.1
Host: 你的模型服务
Authorization: Bearer 你的密钥
Content-Type: application/json

{
  "model": "你选择的模型ID",
  "messages": [
    { "role": "system", "content": "你是简洁的学习助手。" },
    { "role": "user", "content": "请用一句话介绍你能怎样帮助我学习。" }
  ]
}
```

- `model` 选择服务中的具体模型，并不上传模型权重。
- `system` 表达应用提供的行为要求；不能把它当成权限系统。
- `user` 放这次用户的输入。
- 密钥属于请求头，不能放进消息正文、网页前端或提交到 Git。

这里没有聊天历史，也没有数据库连接信息。服务不会因为你在本机有一个 SQLite 文件就能读取它。

## 返回值不是一个裸字符串

下面是离线示例返回的精简响应，省略了真实服务可能提供的 ID、用量和其他字段：

```json
{
  "choices": [
    {
      "message": {
        "role": "assistant",
        "content": "你好！这是无密钥预设响应，不是真实模型生成。"
      },
      "finish_reason": "stop"
    }
  ]
}
```

程序需要检查 HTTP 状态，再解析响应、检查结束原因，最后读取 `message.content`。

如果响应因为长度限制而中断，收到了几个字符不等于生成已经完成。工具请求、拒绝响应和其他返回类型也不能直接当普通文本处理。

## 这段程序怎样连接请求与结果？

以下是帮助理解的核心流程节选，不是完整错误处理实现：

```js
const response = await fetch(endpoint, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ model, messages }),
  signal: AbortSignal.timeout(15_000),
});

if (!response.ok) throw new Error(`HTTP ${response.status}`);
const data = await response.json();
const choice = data.choices[0];
// 还需要检查结束原因和消息形状，然后才能使用 content。
```

完整实现见 [`client.mjs`](https://github.com/yinyanfr/nyarbot/blob/main/website/examples/assistant/client.mjs)。它采用依赖注入：默认使用真实 `fetch`，离线时替换成 `mockFetch`。两条路径共用序列化、响应检查和后续业务代码。

此处返回的是数据。只有命令行里的 `console.log()` 执行后，你才在终端看见它。若未来接入聊天平台，发送成功还要单独判断，不能把“模型生成成功”当成“用户收到消息”。

## 可选：接入真实模型

**这一步才需要密钥，也可能计费。** 先确认你选择的服务和模型支持本课的 Chat Completions 文本格式。工具样章还会要求函数工具支持。仅宣称“兼容 OpenAI”不代表所有字段、模型和行为都兼容。

在本机终端设置三个环境变量：

- `COURSE_ENDPOINT`：完整的 HTTPS 请求地址，包含服务要求的路径。不是只填域名；脚本不自动添加 `/v1`。
- `COURSE_API_KEY`：该服务的密钥。用本机安全的方式设置，不要把真实值写进示例文件、终端截图或共享的 shell 历史。
- `COURSE_MODEL`：从服务当前文档或模型列表查到的可用模型 ID。

然后从 `website/` 运行：

```sh
npm run learn:single -- --live
```

脚本只有收到 `--live` 才会使用真实端点与密钥。离线模式即使环境里有密钥，也不会读取它或发送网络请求。

本例每次请求最多等待 15 秒，不自动重试、不跟随重定向，并拒绝非 HTTPS 端点。**超时不代表服务没有处理或没有计费**；教学适配器不设置各模型专用的输出 token 上限。实验前在服务端设置低额度或消费限制，不要把请求超时当成费用硬上限。

如果失败，先分别检查网络、HTTP 状态、模型支持能力和响应格式，不要立即通过改提示词解决所有问题。完整适配器不将原始响应正文写进错误，避免把服务返回的敏感信息带进日志。

## SDK 到底省掉了什么？

当需要对接不同供应商、处理流式响应、结构化输出或多步调用时，手写每个协议的维护成本会增加。SDK 可以提供统一调用入口、类型和适配器，但底下仍然存在具体协议和真实模型服务。

下面用 AI SDK 的函数展示封装后的形状。`model` 是已经配置好的模型适配对象，不是凭空可用的全局变量：

```js
import { generateText } from "ai";

export async function answer(model) {
  const result = await generateText({
    model,
    system: "你是简洁的学习助手。",
    prompt: "请用一句话介绍你能怎样帮助我学习。",
    maxRetries: 0,
    abortSignal: AbortSignal.timeout(15_000),
  });
  return result.text;
}
```

这段是接口对照，不是本节离线运行入口。`model` 的创建需要选择服务、配置凭据与对应适配器；也可通过 AI Gateway 接入。按照 [AI SDK 提供商配置文档](https://ai-sdk.dev/docs/foundations/providers-and-models)完成配置后，才能调用 `answer(model)`。

| 手写请求                     | SDK 中对应的职责                      |
| ---------------------------- | ------------------------------------- |
| 端点、认证、供应商消息格式   | 模型适配器                            |
| 规则和当前问题               | `system`、`prompt`，或完整 `messages` |
| 解包供应商返回值             | `result.text` 等结果字段              |
| 结束原因、用量、原始响应信息 | 结果对象中的相应元数据                |

统一接口不意味着所有模型功能完全相同。切换模型仍需要验证兼容性和实际表现。

## 练习：故意让响应出问题

在独立练习副本中修改 `mock.mjs`，一次只改一项：

1. 把 HTTP 状态改成 429。
2. 把 `finish_reason` 改成 `length`。
3. 删除 `choices`。

预测每种情况是否应该把内容当正常答案打印，再运行：

```sh
npm run learn:single
npm run test:examples
```

<details>
<summary>验收与解释</summary>

三种情况都不能当成正常完成。命令行应以失败状态结束，而不是打印一个被截断或无法解释的答案。

429 属于服务请求失败；`length` 表示生成未按本例支持的正常方式完成；缺少 `choices` 是协议形状不符合约定。它们不分别等价于“模型不会回答这个问题”。

测试文件中的 `adapter fails closed` 用例覆盖这些路径。修改预设响应后，部分原有成功用例可能按预期失败；完成实验后保留你自己的改动记录，在新的练习副本继续，不要在生产目录做实验。

</details>

参考：[AI SDK 文本生成](https://ai-sdk.dev/docs/ai-sdk-core/generating-text)、[OpenAI 工具调用协议](https://developers.openai.com/api/docs/guides/function-calling)。

接下来用[模型选择与成本](../model-selection/)明确能力和预算，再学习[多轮对话](../conversation/)，让第二次请求真正看见第一次的内容。
