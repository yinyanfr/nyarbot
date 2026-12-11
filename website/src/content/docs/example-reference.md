---
title: 命令与示例索引
description: 集中查阅教学命令、阶段、文件和真实调用范围，不作为首次阅读清单。
---

这是查阅页。第一次只需按[环境准备](../practice/)运行一条命令，后续命令随章节学习。所有命令从 `website/` 执行，不运行机器人。

## 运行命令

<p class="table-hint">手机上可左右滑动表格，查看完整内容。</p>

| 命令                | 入口                                                     |
| ------------------- | -------------------------------------------------------- |
| `test:examples`     | `node --test examples/assistant/*.test.mjs`              |
| `learn:assistant`   | `node examples/assistant/terminal-run.mjs`               |
| `learn:single`      | `node examples/assistant/run.mjs single`                 |
| `learn:chat`        | `node examples/assistant/run.mjs chat`                   |
| `learn:prompt`      | `node examples/assistant/run.mjs prompt`                 |
| `learn:structured`  | `node examples/assistant/run.mjs structured`             |
| `learn:stream`      | `node examples/assistant/run.mjs stream`                 |
| `learn:tools`       | `node examples/assistant/run.mjs tools`                  |
| `learn:memory`      | `node examples/assistant/knowledge-run.mjs memory`       |
| `learn:context`     | `node examples/assistant/knowledge-run.mjs context`      |
| `learn:embeddings`  | `node examples/assistant/knowledge-run.mjs embeddings`   |
| `learn:retrieval`   | `node examples/assistant/knowledge-run.mjs retrieval`    |
| `learn:costs`       | `node examples/assistant/architecture-run.mjs costs`     |
| `learn:workflow`    | `node examples/assistant/architecture-run.mjs workflow`  |
| `learn:delegates`   | `node examples/assistant/architecture-run.mjs delegates` |
| `learn:connections` | `node examples/assistant/external-run.mjs connections`   |
| `learn:search`      | `node examples/assistant/external-run.mjs search`        |
| `learn:media`       | `node examples/assistant/external-run.mjs media`         |
| `learn:speech`      | `node examples/assistant/external-run.mjs speech`        |
| `learn:execution`   | `node examples/assistant/external-run.mjs execution`     |
| `learn:reliability` | `node examples/assistant/production-run.mjs reliability` |
| `learn:approvals`   | `node examples/assistant/production-run.mjs approvals`   |
| `learn:evaluate`    | `node examples/assistant/production-run.mjs evaluation`  |
| `learn:trace`       | `node examples/assistant/production-run.mjs trace`       |
| `learn:responses`   | `node examples/assistant/run.mjs single --responses`     |
| `learn:remember`    | `node examples/assistant/growth-run.mjs remember`        |
| `learn:summary`     | `node examples/assistant/growth-run.mjs summary`         |
| `learn:workbook`    | `node examples/workbook/run.mjs`                         |

`learn:single` 默认保留 Chat Completions 离线协议；`learn:responses` 以 Responses wire shape 打印离线请求。二者内容都是固定剧本。工具示例预期 `modelCalls: 2`、`toolCalls: 1`。

## 检查点与调用范围

| 检查点          | 入口                                    | 在线支持与上限                                                             |
| --------------- | --------------------------------------- | -------------------------------------------------------------------------- |
| A：模型调用     | single、responses                       | 显式 --live 后一次请求                                                     |
| B：对话与输出   | chat、prompt、structured、stream        | --live；chat 两次，其余一次；stream 可 --cancel                            |
| C：工具与流程   | tools、workflow、delegates              | tools 最多三次模型请求、两次工具处理；其余纯离线                           |
| D：记忆与上下文 | memory、context、remember、summary      | memory/context 无模型；remember/summary 支持 --live，各一次                |
| E：向量检索     | embeddings、retrieval                   | 支持 --live，前者一次向量请求，后者最多两次向量加一次生成                  |
| F：可靠应用     | reliability、approvals、evaluate、trace | 只有 evaluate 支持 --live，最多四次；默认固定四题三过                      |
| 整合            | assistant                               | --live 切换回答；--agent 切换控制流；--semantic 要求 --live 并增加向量调用 |

每次在线请求期限十五秒，不自动重试。Responses 客户端单次输出上限 800 token；这不是整次实验金额上限。向量与聊天配置分别见[服务手册](../provider-setup/)。

`learn:connections` 是 MCP 2025-11-25 内存子集，包含发现→模型工具请求→MCP 调用→结果回传；不启动真实服务器。search/media/speech/execution 是离线资料和流程练习，不提供真实搜索、识别、合成或代码沙箱。

## 文件索引

文件位于 `examples/assistant/`，除案例专用模块外，入口都复用同一文本客户端、消息结构和来源校验。`client.mjs` 负责传输，`responses.mjs` 转换协议，`errors.mjs` 负责安全诊断；`growth.mjs` 连接候选确认和摘要；`terminal-assistant.mjs` 组合整个助手。

| 文件                     | 分类               |
| ------------------------ | ------------------ |
| `actions.mjs`            | 教学实现或运行入口 |
| `architecture-run.mjs`   | 教学实现或运行入口 |
| `architecture.mjs`       | 教学实现或运行入口 |
| `architecture.test.mjs`  | 程序测试           |
| `assistant.test.mjs`     | 程序测试           |
| `client.mjs`             | 教学实现或运行入口 |
| `connections.mjs`        | 教学实现或运行入口 |
| `context.mjs`            | 教学实现或运行入口 |
| `conversation.mjs`       | 教学实现或运行入口 |
| `conversation.test.mjs`  | 程序测试           |
| `embedding-client.mjs`   | 教学实现或运行入口 |
| `errors.mjs`             | 教学实现或运行入口 |
| `evaluation.mjs`         | 教学实现或运行入口 |
| `external-run.mjs`       | 教学实现或运行入口 |
| `external-safety.mjs`    | 教学实现或运行入口 |
| `external.test.mjs`      | 程序测试           |
| `growth-run.mjs`         | 教学实现或运行入口 |
| `growth.mjs`             | 教学实现或运行入口 |
| `knowledge-run.mjs`      | 教学实现或运行入口 |
| `knowledge.test.mjs`     | 程序测试           |
| `media.mjs`              | 教学实现或运行入口 |
| `memory.mjs`             | 教学实现或运行入口 |
| `mock.mjs`               | 教学实现或运行入口 |
| `production-run.mjs`     | 教学实现或运行入口 |
| `production.test.mjs`    | 程序测试           |
| `reliability.mjs`        | 教学实现或运行入口 |
| `responses.mjs`          | 教学实现或运行入口 |
| `retrieval.mjs`          | 教学实现或运行入口 |
| `revision.test.mjs`      | 程序测试           |
| `run.mjs`                | 教学实现或运行入口 |
| `streaming.mjs`          | 教学实现或运行入口 |
| `structured.mjs`         | 教学实现或运行入口 |
| `telemetry.mjs`          | 教学实现或运行入口 |
| `terminal-assistant.mjs` | 教学实现或运行入口 |
| `terminal-run.mjs`       | 教学实现或运行入口 |
| `terminal.test.mjs`      | 程序测试           |
| `tools.mjs`              | 教学实现或运行入口 |
| `workbook.test.mjs`      | 程序测试           |

练习骨架、共用验收与参考实现在 `examples/workbook/`，使用方法见[练习册](../workbook/)。

## 怎样读测试结果

`npm run test:examples` 检查程序机制。模拟响应正确不等于模型理解正确。在线 evaluate 返回非零也未必是程序崩溃：退出码 2 表示存在未通过样例，退出码 1 表示运行配置等错误。离线固定四题三过用于检查评分器，正常退出 0。

## 资料保留

独立 SQLite 练习在临时目录运行并清理。整合助手默认内存库；只有显式 --workspace 才创建专属持久目录，不自动清理。会话和 Trace 仍为内存状态。不要把 --workspace 指向生产或共享目录。
