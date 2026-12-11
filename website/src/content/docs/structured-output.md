---
title: 结构化输出：JSON 正确，为什么业务仍会错
description: 从通知抽取演示服务端 Schema 约束、独立结构校验和来源检查，区分格式、事实与授权。
---

你想把“观星活动安排在周六”显示为一张卡片。如果模型返回“时间嘛，大概周六吧”，程序该从哪里取出日期？

一种做法是写提示词“请只输出 JSON”。这有帮助，但任务要求和服务支持的格式约束不是一回事。即使拿到了合法 JSON，也可能字段缺失、类型不对或内容错误。

## 本章要完成的事

能够实现：区别生成约束、运行时结构校验和业务核验，并拒绝错误来源。

## 目标与准备

先完成[提示词设计](../prompt-design/)。本节需要理解对象、类型、空值和运行时校验。

```sh
npm run learn:structured
```

应得到：

```json
{
  "sourceId": "notice-1",
  "data": {
    "topic": "观星",
    "day": "周六",
    "quote": "观星活动安排在周六。"
  }
}
```

`sourceId` 由应用绑定，不让模型任意声明来源。当前只是提取和打印，不写数据库，也不会创建真实日历事件。

## 三种接口目标，别混在一起

| 方式         | 想得到什么                 | 程序下一步                 |
| ------------ | -------------------------- | -------------------------- |
| 自然语言生成 | 一段给人阅读的内容         | 展示、编辑或进一步处理     |
| 结构化输出   | 满足字段约定的数据         | 解析、校验，再用于业务     |
| 工具调用     | 一个请求程序执行动作的提议 | 校验参数与权限，执行并回传 |

它们可能都包含 JSON，但 JSON 只是表示方式。结构化输出不会因为出现 `{"action":"delete"}` 就自动删除文件；是否执行是应用的职责。工具调用也不是一种绕过业务校验的快捷方式。

## “请输出 JSON”、JSON 模式与 Schema 约束

- **提示词要求 JSON：** 用自然语言表达约定，不等于服务启用了格式约束。
- **JSON 模式：** 服务提供 JSON 格式机制，但不一定限制到我们需要的字段和类型。
- **Schema 结构化输出：** 受支持的服务与模型按 JSON Schema 子集约束正常完成、非拒绝的结果。

仍要处理 API 错误、拒绝、截断和不支持的 Schema。不同模型支持的关键字可能不同；不能把“兼容某 API”理解为完整支持结构化输出。

## 格式约束在哪里生效？

假设字段 status 只能是 `scheduled`、`cancelled`、`unknown`。普通提示是在输入中表达要求；服务端结构化机制还可以在生成过程中限制合法候选，例如不能把该字段生成任意第四种值。受约束解码是一类实现思路，具体服务实现和支持的 Schema 子集要看文档。

本地校验发生在结果到达之后，检查外部数据是否符合应用约定。最后还要判断“已经取消”有没有被误写为 scheduled。**生成阶段控制形状、接收阶段验证结构、业务阶段检查含义与权限**，三者时间和职责都不同。

OpenAI Responses 的传输配置如下，复用下文 noticeSchema：

```js
const text = {
  format: { type: "json_schema", name: "notice", strict: true, schema: noticeSchema },
};
// 加到 POST /v1/responses 正文的 text 字段。
```

课程内部仍用 noticeFormat 表达结构，responses.mjs 转换到 text.format；下文 response_format 是 Chat Completions 的协议对照，不是 Responses 的字段位置。

## 完整例子中的 Schema

我们选择三个字段：主题、日期、原文引句。缺少的信息用 `null`，不是猜一个值，也不是字符串 `"null"`：

```js
const noticeSchema = {
  type: "object",
  properties: {
    topic: { type: ["string", "null"] },
    day: { type: ["string", "null"] },
    quote: { type: ["string", "null"] },
  },
  required: ["topic", "day", "quote"],
  additionalProperties: false,
};
```

字段始终存在，但值可空。这样程序可以明确处理“未知”，而不是通过某个键有没有出现来猜模型的意思。

在保留的 Chat Completions 兼容接口中，完整配置是：

```js
const requestFields = {
  response_format: {
    type: "json_schema",
    json_schema: {
      name: "notice",
      strict: true,
      schema: noticeSchema,
    },
  },
};
```

上面两个代码块可以依次使用；请求正文中加入 `response_format` 字段。可运行实现使用 [`structured.mjs`](https://github.com/yinyanfr/nyarbot/blob/main/website/examples/assistant/structured.mjs) 中的 `noticeFormat`，并由客户端放入请求。Responses API 使用不同配置位置，不能原样复制字段。

## 从模型返回到业务可用，经过三层检查

### 一、请求有没有正常完成？

客户端先检查 HTTP、消息角色、拒绝和结束原因。即使收到 `{"topic":"观星"}`，如果服务标记为截断，也不能作为正常完成。

本例拒绝响应会直接结束，不自动重试。实际产品可以把“拒绝”“网络失败”“格式无效”映射为不同状态，而不是统称“AI 坏了”。

### 二、数据结构对不对？

`validateNotice()` 使用 `JSON.parse()`，再检查恰好有三个字段，值只能是非空字符串或 `null`。本例只有一个很小的固定结构，因此手写校验便于观察；它不是通用 JSON Schema 校验器。

服务端约束与本地校验分别承担生成引导和执行端防御。使用 SDK、Zod 等库可以减少重复，但 TypeScript 类型不能验证网络返回的数据。

### 三、业务条件是否满足？

本例再检查：

- 引句必须是当前来源中的连续原文。
- 非空主题和日期必须出现在引句中，不能由模型改写或另造。
- 若主题和日期都为空，引句也应为空。

`sourceId` 从应用持有的输入记录绑定，模型不能替换成另一个来源 ID。

这些检查能排除某些伪造，但**仍不是完整的事实核验**：

```text
原文：观星活动不是周六。
模型抽取 day：周六
```

“周六”确实在原文和引句里，字符串检查会通过，但语义错了。关系、否定、指代和时间变化仍需要更明确的规则、模型评估或人工核对。测试专门记录了这个边界，避免把“来源包含”误当“内容成立”。

## 怎样接入真实服务？

沿用第一次调用的环境变量，然后运行：

```sh
npm run learn:structured -- --live
```

OpenAI 主线需要支持 Responses `text.format` 的 JSON Schema 约束；兼容路径需要支持 `response_format.json_schema` 与 `strict`。不支持时应明确失败；本例不会悄悄降级成“提示词 JSON”后仍声称有同样保证。

## 练习

1. 删除 `day`，或把它改成数字；确认结构校验拒绝。
2. 返回结构正确但引用不存在的文字；确认来源检查拒绝。
3. 为只有活动主题、没有日期的通知设计输出，说明 `null` 的含义。
4. 为否定句、日期变更和转述各写一个真实模型评估样例。

<details>
<summary>验收标准</summary>

前两项是确定性的程序测试。第三项日期应为空，不能凭常识补齐。第四项评价抽取语义，不应由固定 Mock 的成功结果代替。

若将来把这些数据写进数据库，必须再设计身份归属、修改权限和来源生命周期；结构合法并不自动允许写入。

</details>

参考：[结构化输出的保证与限制](https://developers.openai.com/api/docs/guides/structured-outputs)。
