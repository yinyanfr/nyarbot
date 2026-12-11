---
title: 源码地图与练习命令
description: 按目录找到真实源码，在不接入生产服务的情况下运行章节测试。
---

课程代码、行号和测试基于 [发布提交 `2433dea`](https://github.com/yinyanfr/nyarbot/tree/2433deab6c72ea1ccc44b39c22887badfd638fa1)。提交是仓库在某一时刻的版本；固定版本可以让网页的行号和你的练习对应。只读源码时点链接即可，不需要安装任何东西。

[CodeAct 与隔离执行](../codeact/)使用 [`9e0dfae`](https://github.com/yinyanfr/nyarbot/tree/9e0dfae0304532eaf6ec2adcb6a701dddd11fbe7) 快照。若要运行该章测试，请在独立练习副本中将下方 `git switch --detach` 的提交替换为 `9e0dfae0304532eaf6ec2adcb6a701dddd11fbe7`，再安装和编译。基础章节仍对应原版本，不混用行号。

新专题入口：`src/services/bot-rules.ts` 管规则状态和预算，`src/handlers/bot-rules.ts` 管审批按钮与命令；`src/libs/codeact.ts` 管客户端会话，`src/services/codeact-broker.ts` 管隔离 worker，`sandbox/Dockerfile` 定义执行镜像。普通单元测试无需生产配置；真实 gVisor 集成与压力测试另有环境要求，不能把默认跳过视为验收通过。

### 1.1.0 附件专题

[CodeAct 附件读取](../codeact/)的新增内容对应 [`v1.1.0`](https://github.com/yinyanfr/nyarbot/tree/v1.1.0)。在独立练习副本将下面的 checkout 目标替换为 `v1.1.0`，再安装和编译。入口为 `src/libs/telegram-files.ts`、`src/libs/codeact-limits.ts` 和 `sandbox/`。

```sh
node --import=./dist/test-setup.js --test \
  dist/libs/telegram-files.test.js dist/libs/codeact.test.js \
  dist/services/codeact-broker.test.js
```

这些普通测试不需要 Telegram 凭据或 Docker。Python 辅助工具测试需要安装镜像中固定版本的 EbookLib 和 Beautiful Soup，运行 `python3 -B -m unittest discover -s sandbox -p 'test_*.py'`。真实隔离测试另需 Linux、Docker、runsc 和新 worker 镜像；不要在共享生产机器运行 OOM/PID 压力练习。

## 先找到负责的目录

### 1.3.0 管理网站专题

[安全管理面](../admin-web/)对应 [`v1.3.0`](https://github.com/yinyanfr/nyarbot/tree/v1.3.0)。入口为 `admin-web/src/`（React）、`admin-web/server/`（会话和 HTTP 边界）及 `src/admin/`（机器人私有 RPC 与业务操作）。练习用独立副本 checkout `v1.3.0`，根项目安装并编译后运行 `node --import=./dist/test-setup.js --test 'dist/admin/*.test.js'`；再到 `admin-web` 安装并运行 `npm test`。浏览器测试还需 Chromium，详见该章。不需 Telegram 凭据，不启动机器人或生产部署。

### 1.2.0 语音专题

[日语语音](../voice/)使用 [`v1.2.0`](https://github.com/yinyanfr/nyarbot/tree/v1.2.0)。入口为 `src/libs/voice.ts`、`src/handlers/reply-and-track.ts` 和 `compose.voice.yaml`。普通测试模拟 Engine；真实合成测试需显式开启，不发送 Telegram。生产镜像扫描、Telegram 播放与翻译验收不能用单元测试替代。

### 事件与规则专题：统一使用 v7

[持续事件与概念](../event-concept-memory/)和[长久记忆与规则审批](../long-term-rules/)统一使用 SQLite v7 的已部署提交 [`a9a2dc3`](https://github.com/yinyanfr/nyarbot/tree/a9a2dc30f56bd2904c58c7cf924b123d38225aa8)。运行这两章测试时，在独立练习副本中将下方 `git switch --detach` 的提交替换为 `a9a2dc30f56bd2904c58c7cf924b123d38225aa8`，再安装和编译。

事件篇入口为 `src/libs/knowledge.ts`、`src/services/knowledge.ts`、`src/services/knowledge-index.ts`；测试见 `src/services/knowledge.test.ts`、`src/libs/ai.test.ts` 和 `src/libs/group-runtime.test.ts`。规则篇测试见 `src/services/bot-rules.test.ts` 与 `src/handlers/bot-rules.test.ts`。该版本已于 2026-12-10 部署，备份恢复与数据库校验通过；本地练习使用隔离数据库和替代模型，验证的是程序断言，而非真实模型的语义效果。

`src/` 放 TypeScript 源码；`dist/` 是编译后交给 Node.js 运行的 JavaScript；`*.test.ts` 是测试。`website/` 是这门课程本身。要读一条消息，优先找 handler 的入口；遇到「模型没发言」，用函数名 `generateAiTurn` 和 `sendAiMessages` 分别追踪生成与投递。

| 目录                                                                                                              | 找什么                                     | 读完去哪里                                            |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------- |
| [`src/handlers/`](https://github.com/yinyanfr/nyarbot/tree/2433deab6c72ea1ccc44b39c22887badfd638fa1/src/handlers) | Telegram 入口、内容提取、触发和投递        | [消息链路](../message-to-reply/)                      |
| [`src/libs/`](https://github.com/yinyanfr/nyarbot/tree/2433deab6c72ea1ccc44b39c22887badfd638fa1/src/libs)         | Runtime、模型与工具、提示词、MCP、后台日记 | [Agent 与 Harness](../agent-harness/)、[MCP](../mcp/) |
| [`src/services/`](https://github.com/yinyanfr/nyarbot/tree/2433deab6c72ea1ccc44b39c22887badfd638fa1/src/services) | SQLite、结构化记忆、向量索引和 GitHub 发布 | [RAG](../memory-rag/)、[日记案例](../diary/)          |

## 第一次在终端运行

准备 Git 和 Node.js 24.19.0（与课程版本的 CI 一致），用 `node --version` 检查。下面在一个新的练习目录克隆固定提交，从该仓库根目录执行，以免改变你已有工作副本的版本：

```sh
git clone https://github.com/yinyanfr/nyarbot.git nyarbot-course
cd nyarbot-course
git switch --detach 2433deab6c72ea1ccc44b39c22887badfd638fa1
npm ci
npm run build
```

`npm ci` 用仓库锁定的版本安装依赖，`npm run build` 将 `.ts` 编译成 `.js`。这里只运行测试，不需要创建 `.env` 或启动机器人。`--import=./dist/test-setup.js` 在加载测试前准备测试配置；`--test-name-pattern` 按名称挑选想运行的测试。先跑「先查再答」：

```sh
node --import=./dist/test-setup.js --test \
  --test-name-pattern='real SDK loop feeds recall results' dist/libs/ai.test.js
```

输出应包含测试名称和 `pass`，没有 `fail`。如果没有看到对应测试名称，先检查筛选字符串是否拼对；如果提示找不到 `dist` 文件，确认当前目录是 `nyarbot-course` 并成功编译。测试里 `assert.equal(实际值, 期望值)` 的意思是两者必须相等；失败时对照报出的实际值和预期值。

## 按问题选择测试

用表中的片段和文件替换上面命令中 `--test-name-pattern` 的值和最后的路径。去掉名称筛选，就会运行同一文件里的所有测试。

| 想验证什么                             | 测试名称片段                             | 编译后文件                                |
| -------------------------------------- | ---------------------------------------- | ----------------------------------------- |
| 已判为重复的消息是否进入 runtime？     | `deduplicates before user/runtime work`  | `dist/handlers/index.test.js`             |
| 已有回合时，新触发如何等待？           | `marks dirty`                            | `dist/libs/group-runtime.test.js`         |
| 先查再答：模型下一步能看到工具结果吗？ | `real SDK loop feeds recall results`     | `dist/libs/ai.test.js`                    |
| 同一步的抢答会被保留吗？               | `requires a later step before sending`   | `dist/libs/ai.test.js`                    |
| 资料里的标签怎么处理？                 | `session context filters injection`      | `dist/libs/system-prompt.test.js`         |
| 语义与字面召回能一起工作吗？           | `hybrid finds paraphrases`               | `dist/services/memory-embeddings.test.js` |
| 无字幕时能得到什么？                   | `falls back from transcript to metadata` | `dist/libs/video.test.js`                 |
| 哪些模型错误可回退？                   | `fallback uses Gemini only`              | `dist/libs/ai.test.js`                    |
| Pages 恢复后会重发导读吗？             | `a Pages failure does not block`         | `dist/libs/diary.test.js`                 |

课程测试用替代实现和隔离数据验证程序路径。例子里的「测试通过」表示程序满足写下的断言，不表示连过真实聊天群，也不表示某个在线模型会产生完全相同的文字。通常先看测试断言，再沿它调用的函数去看实现，比一开始通读整个文件更容易。

## 项目参考文档

- [运行架构](https://github.com/yinyanfr/nyarbot/blob/main/docs/architecture.zh-CN.md) · [提示词 XML 结构](https://github.com/yinyanfr/nyarbot/blob/main/docs/prompt-xml-schema.md)
- [开发与测试](https://github.com/yinyanfr/nyarbot/blob/main/docs/development.zh-CN.md) · [环境配置](https://github.com/yinyanfr/nyarbot/blob/main/docs/configuration.zh-CN.md)
- [命令与交互](https://github.com/yinyanfr/nyarbot/blob/main/docs/commands-and-interactions.zh-CN.md) · [数据库迁移与备份](https://github.com/yinyanfr/nyarbot/blob/main/docs/database-maintenance.zh-CN.md)
