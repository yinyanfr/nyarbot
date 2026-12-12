---
title: nyarbot 源码地图与工程测试
description: 按任务找到工程参照源码，在不接入生产服务的情况下验证项目机制。
---

## 从当前源码开始

本页是 **nyarbot 工程参照**，不是主课的安装前置。第一次学习请先运行[独立教学项目](../practice/)，无需安装机器人依赖或阅读生产源码。

工程案例以 [main 分支](https://github.com/yinyanfr/nyarbot/tree/main)的当前实现为准，不需要在不同发布版本之间切换。源码链接不固定旧行号，按章内给出的函数名、工具名和测试名查找。

只读源码时点链接即可，不需要安装任何东西。准备动手时，在独立练习目录克隆主线；不要在生产目录切换分支、运行压力测试或加载真实凭据。

## 先找到负责的目录

`src/` 放 TypeScript 源码；`dist/` 是编译后交给 Node.js 运行的 JavaScript；`*.test.ts` 是测试。`website/` 是这门课程本身。

| 路径                                                                                                                                                                                                                                                                                            | 找什么                                    | 对应文章                                                          |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------------------------------- |
| [`src/handlers/`](https://github.com/yinyanfr/nyarbot/tree/main/src/handlers)                                                                                                                                                                                                                   | Telegram 入口、触发、审批及最终投递       | [消息链路](../message-to-reply/)、[规则审批](../long-term-rules/) |
| [`src/libs/group-runtime.ts`](https://github.com/yinyanfr/nyarbot/blob/main/src/libs/group-runtime.ts)                                                                                                                                                                                          | 防抖、running/dirty、主动回合与压缩调度   | [Agent 与 Harness](../agent-harness/)                             |
| [`src/libs/ai.ts`](https://github.com/yinyanfr/nyarbot/blob/main/src/libs/ai.ts)                                                                                                                                                                                                                | 模型调用、工具循环、主轮次与子任务        | [工具调用](../tool-calling/)、[上下文工程](../context/)           |
| [`src/services/`](https://github.com/yinyanfr/nyarbot/tree/main/src/services)                                                                                                                                                                                                                   | SQLite、用户记忆、知识、规则和向量索引    | [RAG](../memory-rag/)、[事件与概念](../event-concept-memory/)     |
| [`src/libs/video.ts`](https://github.com/yinyanfr/nyarbot/blob/main/src/libs/video.ts)                                                                                                                                                                                                          | YouTube 理解与 Bilibili MCP               | [MCP 与多模态](../mcp/)                                           |
| [`src/libs/diary.ts`](https://github.com/yinyanfr/nyarbot/blob/main/src/libs/diary.ts)                                                                                                                                                                                                          | 素材、正文、分目的地发布与补发            | [日记案例](../diary/)                                             |
| [`src/libs/voice.ts`](https://github.com/yinyanfr/nyarbot/blob/main/src/libs/voice.ts)                                                                                                                                                                                                          | 日语台词校验、合成、编码与取消            | [日语语音](../voice/)                                             |
| [`src/libs/telegram-files.ts`](https://github.com/yinyanfr/nyarbot/blob/main/src/libs/telegram-files.ts)、[`src/services/codeact-broker.ts`](https://github.com/yinyanfr/nyarbot/blob/main/src/services/codeact-broker.ts)、[`sandbox/`](https://github.com/yinyanfr/nyarbot/tree/main/sandbox) | 附件授权、隔离会话、文件处理与资源预算    | [CodeAct](../codeact/)                                            |
| [`admin-web/`](https://github.com/yinyanfr/nyarbot/tree/main/admin-web)、[`src/admin/`](https://github.com/yinyanfr/nyarbot/tree/main/src/admin)                                                                                                                                                | React 界面、网站会话、私有 RPC 与业务操作 | [管理网站](../admin-web/)                                         |

要读一条消息，优先找 handler 的入口；遇到「模型没发言」，用函数名 `generateAiTurn` 和 `sendAiMessages` 分别追踪生成与投递。

## 第一次在终端运行

准备 Git 和根项目 CI 使用的 Node.js（当前为 24.19.0），用 `node --version` 检查。管理网站的安装与测试使用其 CI 的 Node 环境（当前为 26.15.0）；更新要求以[当前 CI 配置](https://github.com/yinyanfr/nyarbot/blob/main/.github/workflows/ci.yml)为准。

下面在一个新的练习目录克隆主线，从该仓库根目录执行，以免改变你已有工作副本：

```sh
git clone --branch main https://github.com/yinyanfr/nyarbot.git nyarbot-course
cd nyarbot-course
npm ci
npm run build
```

`npm ci` 用锁文件安装依赖，`npm run build` 将 `.ts` 编译成 `.js`。这里只运行普通测试，不需要创建 `.env` 或启动机器人。`--import=./dist/test-setup.js` 在加载测试前准备测试配置；`--test-name-pattern` 按名称挑选想运行的测试。先跑「先查再答」：

```sh
node --import=./dist/test-setup.js --test \
  --test-name-pattern='real SDK loop feeds recall results' dist/libs/ai.test.js
```

输出应包含测试名称和 `pass`，没有 `fail`。如果没有看到对应测试名称，先检查筛选字符串是否拼对；如果提示找不到 `dist` 文件，确认当前目录是 `nyarbot-course` 并成功编译。测试里 `assert.equal(实际值, 期望值)` 的意思是两者必须相等；失败时对照报出的实际值和预期值。

## 按问题选择测试

用表中的片段和文件替换上面命令中 `--test-name-pattern` 的值和最后的路径。去掉名称筛选，就会运行同一文件里的所有测试。

| 想验证什么                             | 测试名称片段                                                    | 编译后文件                                  |
| -------------------------------------- | --------------------------------------------------------------- | ------------------------------------------- |
| 已判为重复的消息是否进入 runtime？     | `deduplicates before user/runtime work`                         | `dist/handlers/index.test.js`               |
| 已有回合时，新触发如何等待？           | `marks dirty`                                                   | `dist/libs/group-runtime.test.js`           |
| 先查再答：模型下一步能看到工具结果吗？ | `real SDK loop feeds recall results`                            | `dist/libs/ai.test.js`                      |
| 同一步的抢答会被保留吗？               | `requires a later step before sending`                          | `dist/libs/ai.test.js`                      |
| 资料里的标签怎么处理？                 | `session context filters injection`                             | `dist/libs/system-prompt.test.js`           |
| 语义与字面召回能一起工作吗？           | `hybrid finds paraphrases`                                      | `dist/services/memory-embeddings.test.js`   |
| 无字幕时能得到什么？                   | `falls back from transcript to metadata`                        | `dist/libs/video.test.js`                   |
| 哪些模型错误可回退？                   | `fallback uses Gemini only`                                     | `dist/libs/ai.test.js`                      |
| GitHub 恢复后会重发频道和导读吗？      | `manual retry resumes a saved diary after GitHub fails`         | `dist/libs/diary.test.js`                   |
| 群导读是否使用真实频道链接？           | `new diary notifications link to the persisted channel message` | `dist/libs/diary.test.js`                   |
| 事件能否被无效结束证据关闭？           | `negated completion cannot close`                               | `dist/services/knowledge.test.js`           |
| 超过旧容量后，经历和阶段会消失吗？     | `more than twenty experiences survive`                          | `dist/services/knowledge.test.js`           |
| 后补开始时间是否同步结构化表？         | `a newly supplied start time stays synchronized`                | `dist/services/knowledge.test.js`           |
| 迁移是否在压缩前使用历史时间？         | `user memory migration preserves the original recording time`   | `dist/services/knowledge-migration.test.js` |
| 设定槽位能否静默覆盖？                 | `setting slots require explicit replacement`                    | `dist/services/bot-rules.test.js`           |

课程测试用替代实现和隔离数据验证程序路径。「测试通过」表示程序满足写下的断言，不表示连过真实聊天群，也不表示某个在线模型会产生完全相同的文字。通常先看测试断言，再沿它调用的函数去看实现，比一开始通读整个文件更容易。

## 专题练习与环境边界

- **经历、迁移和规则**：从 `src/services/knowledge.test.ts`、`knowledge-migration.test.ts`、`bot-rules.test.ts` 和 `src/handlers/bot-rules.test.ts` 开始。结构化表与投影同步在 `src/services/experience-storage.ts`；v8 schema 在 `experience-schema.ts`，迁移入口在 `src/scripts/migrate-knowledge.ts`。来源校验、修订和 reset 代次属于程序断言，不证明模型永远能正确提取。迁移练习只用合成材料，不加载群聊导出。
- **附件和 CodeAct**：普通测试见 `src/libs/telegram-files.test.ts`、`src/libs/codeact.test.ts`、`src/services/codeact-broker.test.ts`。Python 辅助工具测试需要镜像中声明的依赖；真实隔离测试另需 Linux、Docker、runsc 和显式开关，默认跳过不等于验收通过。OOM／PID 压力练习只能在专用环境运行。
- **语音**：普通测试模拟 Engine，不发 Telegram、不下载模型。真实合成、翻译和播放需另外验收。
- **管理网站**：根项目编译后运行 `node --import=./dist/test-setup.js --test 'dist/admin/*.test.js'`；在 `admin-web/` 安装依赖后运行 `npm test`。浏览器测试还需 Chromium，步骤见[管理网站](../admin-web/#沿源码验证)，不使用真实 Widget 登录或生产数据库。

## 项目参考文档

- [运行架构](https://github.com/yinyanfr/nyarbot/blob/main/docs/architecture.zh-CN.md) · [提示词 XML 结构](https://github.com/yinyanfr/nyarbot/blob/main/docs/prompt-xml-schema.md)
- [开发与测试](https://github.com/yinyanfr/nyarbot/blob/main/docs/development.zh-CN.md) · [环境配置](https://github.com/yinyanfr/nyarbot/blob/main/docs/configuration.zh-CN.md)
- [命令与交互](https://github.com/yinyanfr/nyarbot/blob/main/docs/commands-and-interactions.zh-CN.md) · [数据库迁移与备份](https://github.com/yinyanfr/nyarbot/blob/main/docs/database-maintenance.zh-CN.md)
