---
title: API、RPC 与 MCP：外部能力怎样接进来
description: 对比直接 API 与协议化工具连接，从发现、调用和返回解释 MCP 的职责、版本与信任边界。
---

资料助手要读取一个活动服务，先写一个 HTTP 请求通常就够了。为什么还会出现 MCP？因为当许多应用要接许多服务时，重复编写发现、参数说明、调用与返回适配会增加维护成本。

前置：[工具调用](../tool-calling/)与[Workflow](../agent-workflow/)。本节先看协议数据，不安装外部服务器：

```sh
npm run learn:connections
```

输出包括直接读取结果、MCP 工具清单、同一条通知的读取结果，以及完整请求／响应记录。全部在进程内完成，无网络、子进程或密钥。

## 本章要完成的事

能够实现协议桥接：把已审核 MCP 工具映射给模型，再把请求与结果跨两层关联。

## 先用最简单的 API

假设活动服务有 `GET /notices/sky`：

```text
模型输出 read_notice({id:"sky"})
  → 应用校验参数与当前身份
  → HTTP 客户端请求活动服务
  → 检查状态码、解析与限制返回大小
  → 工具结果交回模型
```

模型不需要直接知道服务的 Token。应用可以用现有数据库或函数实现同一个工具，也可以将它包装为远程 API。**工具调用是模型与应用之间的动作约定；外部接口是应用实现动作的一种方式。**

当只接一个稳定服务时，直接 API 往往更清晰。MCP 不会让上游接口、业务知识、授权和错误处理消失。

## RPC 比 HTTP 多回答了什么？

HTTP 规定请求与响应怎样传输；RPC 表达“调用一个方法及其参数”。JSON-RPC 2.0 是一种具体消息格式：

```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "method": "tools/call",
  "params": { "name": "read_notice", "arguments": { "id": "sky" } }
}
```

`id` 用于匹配请求与响应，不是通知 ID，也不是聊天工具的 `tool_call_id`。这几个标识跨不同层，不要混用。没有请求 ID 的通知（notification）不应当作普通请求等待结果。

## MCP 的三种角色与三种能力

```text
用户 ↔ Host（你的资料助手）
         └ Client（连接与协议适配）
              ↔ Server（暴露工具与资料）
                   ↔ 活动 API / 数据库
```

- **Host：** 决定接入哪些服务、暴露什么给模型、如何获得同意与交付结果。
- **Client：** 代表 Host 与某个 Server 交换协议消息。
- **Server：** 实现所声明的能力；可以再调用别的业务服务。

服务器常见能力包括：

| 能力      | 解决什么                      | 不是怎样的保证               |
| --------- | ----------------------------- | ---------------------------- |
| Tools     | 发现与调用可执行操作          | 名字叫 read 不保证只读       |
| Resources | 按 URI 暴露可读取的上下文资料 | URI 存在不代表当前用户有权限 |
| Prompts   | 提供可发现、带参数的提示模板  | 外部模板不是你的系统权威     |

不是每个服务器都提供全部能力。模型也不会自动收到全部资源；Host 仍需选择、授权并把需要的内容放入请求。

## 沿一次具体交互走完

为使练习可重复，示例明确固定在 **MCP `2025-11-25` 的少量文本方法**，不声称实现当前最新协议。后续版本可能改变握手与能力协商；实际接入应按所选 SDK 和服务器共同支持的版本核对。

本例依次发送：

1. `initialize`：交换版本、客户端信息和能力。
2. `notifications/initialized`：客户端表示准备就绪，无响应正文。
3. `tools/list`：取得 `read_notice` 的名称、说明与 `inputSchema`。
4. `tools/call`：传入 `{ "id": "sky" }`，取得文本内容。

服务器返回的一段工具结果是：

```json
{
  "jsonrpc": "2.0",
  "id": 3,
  "result": {
    "content": [
      { "type": "text", "text": "{\"id\":\"sky\",\"text\":\"观星活动在周六晚上。带上保暖衣物。\"}" }
    ],
    "isError": false
  }
}
```

外层 JSON-RPC 说明方法调用如何返回，`content` 是 MCP 的工具内容；这里的文本恰好又是业务 JSON。三层各有校验，不是 `JSON.parse()` 一次就万事大吉。

实现见 [`connections.mjs`](https://github.com/yinyanfr/nyarbot/blob/main/website/examples/assistant/connections.mjs)：直接 API 与协议服务器复用同一业务读取函数；当前身份由应用绑定，参数中不能增加 `owner` 切换身份。客户端核对响应 ID、版本、tools 能力和业务结果。

## 发现的工具怎样进入模型回合？

现在把前面工具调用课接过来。`runMcpAssistant()` 先调用 listTools，核对审核过的定义，再把 MCP 描述映射为应用的函数工具：

```js
const definitions = discovered.map((item) => ({
  type: "function",
  function: {
    name: item.name,
    description: item.description,
    parameters: item.inputSchema,
  },
}));
```

这是形状转换，不能替代信任审核。模型响应 read_notice 后，执行器校验名字，解析 arguments，并调用 client.readNotice；客户端再发送 tools/call。MCP 结果经业务检查后，循环把它作为关联的工具结果交回模型。

| 层次         | 当前例子                         | 标识作用                       |
| ------------ | -------------------------------- | ------------------------------ |
| 模型可见定义 | read_notice + 参数 Schema        | 说明可提议的动作               |
| 模型请求     | 调用 ID model-c1，参数 id=sky    | 将本次调用和工具结果配对       |
| MCP 请求     | JSON-RPC ID 4，method=tools/call | 将宿主与 Server 的协议响应配对 |
| 业务数据     | 通知 ID sky                      | 指定要读取哪条通知             |
| 回传模型     | 工具结果关联 model-c1            | 后续模型据资料作答             |

三种 ID 不必相同。Responses 转换再将模型侧结果映射为 function_call_output.call_id，不把 JSON-RPC ID 当 call_id。

运行 `learn:connections` 可观察 modelLoop 中的完整消息，以及 transcript 中实际发生的 MCP 交换。工作者是固定函数，未调用线上模型；但发现、映射、执行和回传都运行实际教学代码。接真实 MCP 服务还需要所选 SDK 的传输与生命周期管理，本内存子集不承担这些职责。

## 发现不等于信任，连接不等于授权

工具说明和 Schema 来自服务器，也是外部输入。不能因为某项新工具出现，就自动给它凭据或允许执行。本例只接受一项审核过的固定工具定义；定义变化会要求重新审核。按 JSON 字符串精确比较只是教学中的保守策略，不是通用 Schema 等价比较器。

真实 MCP 服务器可能是本地程序，也可能是远程服务：

- 本地 stdio 服务意味着你启动了一个程序。它继承哪些环境变量、可读哪些文件，取决于启动配置与隔离，不由“MCP”三个字保证。
- 远程服务需要传输、服务身份、授权范围和凭据管理。不要把发给某个服务的令牌无条件转发给另一个服务。

授权仍应在每次业务读取时检查，猜到资料 ID 不是获得授权。只读操作也可能泄露秘密或消耗额度。

## 两种错误不能混为一谈

- **协议错误：** 方法或工具不存在、请求无法处理等，返回 JSON-RPC `error`。
- **工具执行错误：** 方法已接收但业务失败，可能在 `result` 中返回 `isError: true`。

因此有 `result` 不代表业务成功；HTTP 200 也不证明工具已完成。演示客户端将错误明确抛出，不把错误文字当作成功通知。

本例没有 stdio／Streamable HTTP、OAuth、分页、并发路由、远程取消、连接恢复或通用 Schema 校验；内存消息长度检查也不是网络流量上限。它是协议观察练习，不是可部署 MCP SDK。

## 练习与验收

1. 对比 `direct` 与 `viaMcp`，指出业务操作没有改变，哪些包装是新增的。
2. 修改响应 ID 或版本，确认客户端停止，而非静默采用不兼容结果。
3. 请求别人的通知、增加 `owner` 参数，确认服务器拒绝。
4. 为自己的需求比较直接 API 与 MCP：是否需要多客户端复用、发现与标准工具描述？如果不需要，说明为什么保持直接 API 更简单。

参考固定版本的[生命周期](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)与[工具协议](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)，以及[当前安全建议](https://modelcontextprotocol.io/specification/latest/basic/security_best_practices)。nyarbot 的 [MCP 工程参照](../mcp/)可后读。
