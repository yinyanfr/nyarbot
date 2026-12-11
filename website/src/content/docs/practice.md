---
title: 教学项目：从一次调用到资料助手
description: 在独立终端项目中逐步增加能力，明确无密钥测试、真实模型实验和结课项目的验收边界。
---

本课程的动手主线是一个**终端资料助手**。它不是 nyarbot 的缩小配置，也不连接真实群、生产数据库或管理后台。

我们先写一个容易看懂的版本，遇到明确问题后才增加机制：不知道前文，再保存历史；缺少资料，再增加工具；历史太长，再考虑摘要和检索。

## 先跑起来

准备 Git 与 Node.js 24.19.0 或更新版本。若已有仓库，直接进入 `website/`；否则在新的练习目录执行：

```sh
git clone https://github.com/yinyanfr/nyarbot.git ai-course
cd ai-course/website
node --version
npm run learn:single
npm run learn:chat
npm run learn:prompt
npm run learn:structured
npm run learn:stream
npm run learn:tools
npm run learn:memory
npm run learn:context
npm run learn:embeddings
npm run learn:retrieval
npm run learn:costs
npm run learn:workflow
npm run learn:delegates
npm run learn:connections
npm run learn:search
npm run learn:media
npm run learn:speech
npm run learn:execution
npm run learn:reliability
npm run learn:approvals
npm run learn:evaluate
npm run learn:trace
npm run test:examples
```

**这些教学示例不需要 `npm ci`、密钥、Telegram 或 Docker。** 仅使用 Node 内置能力。若要启动或构建课程网站，才需要在 `website/` 执行 `npm ci`。

首次命令输出应说明“离线练习”；工具示例应输出 `modelCalls: 2`、`toolCalls: 1` 和包含周六晚上的预设答案。测试应全部通过。

## 文件与职责

示例在 [`website/examples/assistant/`](https://github.com/yinyanfr/nyarbot/tree/main/website/examples/assistant)：

| 文件                     | 职责                                           |
| ------------------------ | ---------------------------------------------- |
| `client.mjs`             | 序列化请求、调用接口、检查响应                 |
| `mock.mjs`               | 固定教学剧本，不访问模型或网络                 |
| `conversation.mjs`       | 会话历史、完成后提交、并发保护与摘要提示构造   |
| `structured.mjs`         | 通知 Schema、结构校验与原文来源检查            |
| `streaming.mjs`          | 文本 SSE 子集、增量预览、完成判定与取消        |
| `tools.mjs`              | 工具说明、独立参数校验、只读查询和有界循环     |
| `memory.mjs`             | 独立 SQLite、身份范围、来源、修订与删除        |
| `context.mjs`            | 完整回合与证据选择、字符预算、摘要分层         |
| `retrieval.mjs`          | 手工向量演示、版本校验、RRF 与检索问答         |
| `embedding-client.mjs`   | 可选真实 Embedding HTTP 适配器                 |
| `knowledge-run.mjs`      | 记忆、上下文、向量与检索的独立阶段入口         |
| `architecture.mjs`       | 费用子集计算、固定流程、隔离分组与结果校验     |
| `architecture-run.mjs`   | 费用、固定流程与一次性委托的纯离线入口         |
| `connections.mjs`        | 直接 API 与 MCP 固定版本文本子集、内存消息交换 |
| `external-safety.mjs`    | 网页目录、正文证据与只允许 count／sum 的计划   |
| `media.mjs`              | 内置图像请求、媒体来源与覆盖、语音交付状态     |
| `external-run.mjs`       | 外部连接、搜索、媒体、语音与执行的纯离线入口   |
| `actions.mjs`            | 独立 SQLite 提案、审批期限、领取与交付未知     |
| `reliability.mjs`        | 只读操作的有界重试、退避抖动与取消传递         |
| `evaluation.mjs`         | 虚构通知样例、独立输入、精确结构评分           |
| `telemetry.mjs`          | 有界内存跨度、父子关联与字段白名单             |
| `production-run.mjs`     | F 机制入口；只有评估支持显式在线模式           |
| `terminal-assistant.mjs` | 资料、会话、审批、模拟交付与追踪的组合         |
| `terminal-run.mjs`       | 交互入口、离线／在线选择与专属持久目录         |
| `run.mjs`                | 命令行阶段选择；只有显式 `--live` 才接在线服务 |
| `assistant.test.mjs`     | 程序行为测试，不评价模型语言能力               |
| `conversation.test.mjs`  | 历史、提取、流式分块、截断和取消测试           |
| `knowledge.test.mjs`     | 持久化、隔离、版本、预算、索引与向量协议测试   |
| `architecture.test.mjs`  | 缓存费用、资料范围、并行、部分失败与来源测试   |
| `external.test.mjs`      | 协议关联、身份、地址目录、媒体覆盖与失败阶段   |
| `production.test.mjs`    | 审批、崩溃窗口、并发领取、重试、评分与追踪     |
| `terminal.test.mjs`      | 交互链路、资料变更、失败历史与跨进程恢复       |

使用 `.mjs` 是为了让示例能直接运行，不要求先学构建工具。理解流程后可以迁移成 TypeScript，类型检查仍不能代替对外部输入的运行时校验。

## 渐进式检查点

| 检查点          | 要增加的能力                         | 验收                                         | 运行入口                                                                |
| --------------- | ------------------------------------ | -------------------------------------------- | ----------------------------------------------------------------------- |
| A：第一次调用   | 请求、解析、失败处理                 | 正常文本可用，异常响应明确失败               | `learn:single`                                                          |
| B：连续聊天     | 消息角色、历史、结构化输出、流式展示 | 连续提问能引用前文；错误结构被拒绝           | `learn:chat`、`learn:prompt`、`learn:structured`、`learn:stream`        |
| C：选择动作     | 工具定义、校验、回传、循环与预算     | 结果匹配调用 ID；无效输入不执行；循环有界    | `learn:tools`                                                           |
| D：记忆生命周期 | SQLite、写入、修正、删除和关键词查询 | 事实可追溯；修正和删除后不再使用旧结果       | `learn:memory`、`learn:context`                                         |
| E：资料检索     | Embedding、索引、混合检索和证据引用  | 验证检索链路；在线实验另评召回与回答质量     | `learn:embeddings`、`learn:retrieval`                                   |
| F：可靠应用     | 外部扩展、审批、执行记录与评估       | 验证故障、权限、恢复与评分机制；真实交付另验 | `learn:reliability`、`learn:approvals`、`learn:evaluate`、`learn:trace` |

检查点是学习机制的递进，不是项目发布版本，不要求切换 Git 标签。B 分别观察历史、提示、提取与流式机制，D、E 分别观察资料与检索；交互式使用见下方[整合入口](#整合入口从分散机制到交互助手)。生产索引与自动压缩不在这些独立脚本的实现范围内。

会话示例在内存里保存成功历史，最多四轮，不写数据库。流式例子可用 `npm run learn:stream -- --cancel` 在首次文本预览后取消，检查未完成内容不会进入成功历史。

记忆与检索示例使用 Node 内置 `node:sqlite`，可能显示版本相关提示；它们只在系统临时目录创建自己的 SQLite，结束时清理，不读取生产路径。`learn:memory` 会关闭并重新打开文件验证持久化，但不会留下长期个人资料。上下文示例使用字符而非 token 预算，摘要是预设文字，不调用摘要模型。

### 架构选择练习

- `learn:costs` 对虚构用量和单价计算两次请求费用，区分总输入与其中的缓存命中，不测真实 token 或账单。
- `learn:workflow` 展示固定资料过滤→一次摘录→来源校验。
- `learn:delegates` 固定分两组并行处理，最多两个一次性工作者，隔离输入并汇总部分失败；没有动态任务规划或子 Agent 工具循环。

这三个入口只支持离线，拒绝 `--live`。它们补充检查点 C 的架构理解，不承担 F 的持久审批与恢复职责；本地工作者也不模拟远程超时或父任务取消。[模型选择](../model-selection/)、[Agent 与 Workflow](../agent-workflow/)、[子智能体](../subagents/)解释机制与练习验收；[微调取舍](../adaptation/)以独立设计记录验收，不要求训练模型。

### 外部能力与安全练习

- `learn:connections` 打印直接 API 与 MCP 内存交互，固定协议 `2025-11-25` 的少量方法；不启动服务器，不是完整 MCP 实现或最新版本宣称。
- `learn:search` 从预审的两页虚构目录读正文，保留来源、否定与注入测试文字；没有真实搜索或网页下载，不是通用 SSRF 防护器。
- `learn:media` 编码内置 1×1 PNG 并打印请求结构，附带预设字幕与覆盖说明；没有视觉识别、OCR、ASR 或视频理解。
- `learn:speech` 用三个对象替身模拟合成、编码与回执；没有可播放音频或真实交付。
- `learn:execution` 只解释 `count`／`sum` 计划，拒绝任意代码；没有子进程、容器或代码沙箱。

五项都拒绝 `--live`，不读取真实凭据。它们建立检查点 F 的前置机制，不能单独证明真实外部接入或可靠交付。[外部连接](../external-connections/)到[执行安全](../execution-safety/)的主课分别给出后续接入要求与练习边界。

### 可靠性、审批与评估练习

- `learn:reliability` 模拟一次瞬时读取失败，记录计划退避后成功；示例不实际等待，不适用于副作用重发。
- `learn:approvals` 在专属临时 SQLite 内验证审批、领取、回执未知与重开后阻止重发，最后模拟人工核对；不读生产库，没有真实发布或认证界面。
- `learn:evaluate` 用四份固定输出验证评分器，故意一题错误，预期 `passed: 3`；这不是模型 75% 正确率，也不是单元测试失败。
- `learn:trace` 记录虚构阶段耗时和用量，只保留白名单元数据，不存正文或密钥；不是完整监控平台。

F 的独立练习由下方整合入口连接到资料、会话、审批和追踪。审批／核对接口只能来自可信应用层；真实认证、远端幂等、自动对账、持久审计与生产调度属于生产接入设计，不由本地替身保证。不要把 unknown／running 在重启后清空重发。

## 两条运行路径，各证明什么？

### 无密钥路径：验证程序

模拟接口按固定剧本返回响应。我们可以验证消息构造、工具结果回传、非法输入和停止条件。离线模式不受真实密钥环境变量影响。

但它**不能证明**模型理解问题、选对工具、忠实引用资料，也不能估计真实费用和延迟。工具脚本固定查询“观星”，即使改变问题，也不会像真正模型那样理解新要求。

Embedding 默认也是手工查表，不是本地运行向量模型。未登记文本会报错；离线相似度与 RRF 测试不等于真实召回率评估。

### 在线路径：观察模型表现

按[第一次调用](../model-call/#可选接入真实模型)配置服务后，显式添加 `--live`：

```sh
npm run learn:single -- --live
npm run learn:chat -- --live
npm run learn:prompt -- --live
npm run learn:structured -- --live
npm run learn:stream -- --live
npm run learn:tools -- --live
```

工具阶段最多 3 次模型请求、2 次工具处理；每次请求超时 15 秒。这些不是消费硬上限。真实响应不必与离线逐字相同，应检查是否满足任务要求。

聊天演示发送两次请求；提示、提取和流式演示各发送一次。结构化输出需要服务支持 `json_schema` 且不自动降级；流式仅支持课程明确说明的 Chat Completions 文本 SSE 子集。已显示的流式内容是预览，只有正常完成才提交到内存历史。

在线模式会把问题、工具说明和需要回传的资料发送到你配置的服务。只使用虚构或获准发送的数据，先设置低额度；不要使用生产凭据或真实个人聊天材料。

### 向量与检索的在线实验

向量服务需要独立配置 `COURSE_EMBEDDING_ENDPOINT`、`COURSE_EMBEDDING_API_KEY`、`COURSE_EMBEDDING_MODEL`。具体协议与边界见 [Embedding](../embeddings/)。

```sh
npm run learn:embeddings -- --live
npm run learn:retrieval -- --live
```

前者只需向量服务，发送一个两文本批次。后者还需聊天服务：资料编码一次、查询编码一次，有可用资料时生成一次，最多三次请求。索引本次重建，不复用手工向量。`learn:memory` 与 `learn:context` 不支持 `--live`，因为这两项没有模型操作。

### 可选真实模型评估

```sh
npm run learn:evaluate -- --live
```

使用聊天配置和 `json_schema`，最多四次模型请求，每次期限 15 秒，不自动重试；生成器不收到预期标签。在线全部通过退出 0，有未通过项退出 2，配置等运行错误退出 1。只输出版本与逐题评分，不输出原始回答。四题为公开教学集，不能代替完整独立评估；详见 [Evaluation](../evaluation/)。其余三个 F 入口拒绝 `--live`。

## 怎样从观察走向独立开发？

每个阶段按四步练习：

1. **读完整例子：**画出输入、输出和执行顺序。
2. **补全局部：**增加一个字段、分支或失败测试。
3. **修改需求：**换一组资料，解释哪些代码需要变。
4. **独立实现：**换领域，从需求和验收条件开始，而不是只改变量名。

## 整合入口：从分散机制到交互助手

```sh
npm run learn:assistant
npm run learn:assistant -- --workspace ./course-workspace
```

前者默认内存库，退出丢失；后者建立或重开专属教学目录，保留资料与动作，不自动删除。完整输入脚本、审批演示、在线回答配置和端到端验收见[独立结课](../independent-capstone/)。

入口为 `terminal-run.mjs`，组合逻辑为 `terminal-assistant.mjs`，端到端测试为 `terminal.test.mjs`。它把当前 SQLite 资料、参数校验的关键词只读工具、有界会话与上下文、人工命令审批、模拟交付和最新 Trace 连起来；`/evaluate` 始终检查固定输出，不评估当前模型。`--live` 只切换普通回答，最多十二次请求，每次十五秒，不重试。

前面的 A—F 命令是单项机制练习，整合入口是固定 Workflow。它不包含模型自主工具循环、语义索引或媒体能力，发布始终是模拟；自动压缩、生产审批 UI 和自动对账属于按需求选择的扩展，不是本入口的功能。

## 结课任务规格

选择一个自己的场景，例如公开书目助手或项目资料助手。最终项目应包含：

- 连续对话、至少一个有参数校验的只读工具。
- 可修正、可删除、带来源的持久资料，以及明确的访问范围。
- 对工具、模型请求和上下文的预算。
- 检索结果或其他证据与回答之间的可追踪关系。
- 程序测试，以及独立于 Mock 的模型评估样例。
- 超时、无资料、非法参数、检索失败等情况的处理。
- 一份模型选择与预算说明；解释为什么采用或不采用 Agent、委托、RAG 与微调。

提交代码之外，还要说明：为什么选这些机制，哪些能力没有实现，哪些测试没有覆盖，以及一次错误回答应从哪里排查。

不要求 Telegram、管理网站或 Docker，也不限制“两百行”。已有纵向参考实现不等于你的作业已经完成；需要迁移场景、补充真实效果评估并解释自己的取舍，而不是照抄命令后宣称生产就绪。
