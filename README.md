# nyarbot

> [English README](README.en.md)

一只住在 Telegram 群聊里的傲娇高中生猫娘 AI。

[![Release](https://img.shields.io/badge/release-1.5.1-8b5cf6?style=flat-square)](CHANGELOG.md)
[![Node.js](https://img.shields.io/badge/node-%3E%3D24-3c873a?style=flat-square&logo=nodedotjs&logoColor=white)](docs/development.zh-CN.md#前置条件)
[![TypeScript](https://img.shields.io/badge/typescript-ESM-3178c6?style=flat-square&logo=typescript&logoColor=white)](tsconfig.json)
[![Telegram](https://img.shields.io/badge/telegram-bot-26a5e4?style=flat-square&logo=telegram&logoColor=white)](https://core.telegram.org/bots/api)
[![AI SDK](https://img.shields.io/badge/AI%20SDK-v6-black?style=flat-square&logo=vercel&logoColor=white)](https://sdk.vercel.ai)
[![License](https://img.shields.io/badge/license-ISC-0f172a?style=flat-square)](package.json)

基于 [grammy](https://grammy.dev) 和 [Vercel AI SDK](https://sdk.vercel.ai) 构建：DeepSeek Flash 负责群聊、工具调用和图片理解，日常显式关闭思考，advisor 才启用 high 思考；不可用时由 Gemini 3.5 Flash-Lite 接管回复，Gemini 还经 Cloudflare AI Gateway 负责日记生成与导读。统一 SQLite 数据库负责持久化。它不是一个“问答机器人”，而是一个真正有群聊人格、会主动参与、会记人、会写日记的长期群友。

## Overview

- **像群友，不像客服**：默认是自然聊天 bot，不是命令行助手套壳
- **工具调用驱动**：回复、沉默、贴纸、联网、看图、写日记都走显式 tool-call 架构
- **长期上下文**：支持昵称、记忆、对话缓冲、主动插话、日记归档
- **本地路由提速**：短聊、技术题、详细解释、当前事实查询会先走本地判断，再按需升级到 advisor / 分类模型
- **发布链路完整**：持续运行时在中午、晚间和跨天发布词云；午夜日记可连同词云推送到博客与 Telegram 频道
- **安全性有专门收口**：对 prompt injection、外部内容回流、memory 污染做了专门防护
- **可选管理网站**：Telegram 登录、运行概览、数据浏览和业务编辑、白名单功能控制台；普通用户只见占位页。[管理指南](docs/admin-web.zh-CN.md)

## Highlights

| 能力           | 说明                                                                        |
| -------------- | --------------------------------------------------------------------------- |
| 自然聊天       | `@` 她或回复她就能触发对话，支持傲娇猫娘风格、短消息节奏、贴纸收尾          |
| 严肃模式       | 编程 / 数学 / 技术问题会自动降低人设强度，直接进入认真回答                  |
| 联网与外部内容 | 涉及时效性内容时强制 `webSearch`，链接和媒体只在必要时按需抓取              |
| 主动插话       | 两阶段探测，只回应最新候选消息；生成期间有新活动会取消过时回复              |
| 记忆系统       | 支持昵称、用户记忆、好感度告白回应、早安 / 晚安链路                         |
| 日记系统       | 自动记录观察，跨天生成日记，支持 GitHub / Hexo 发布与 Telegram channel 推送 |
| 词云系统       | 本地保存最近 10 天群消息，运行期间分时发布彩色正方形词云并附活跃榜          |

## Features

- 💬 **自然聊天**：@ 她或回复她即可触发；有“喵”“哼”“笨蛋”式傲娇口吻，也会根据场景收敛
- 🧠 **严肃模式**：遇到编程、学术、技术分析类问题会优先给清晰答案
- 🔍 **联网搜索**：涉及时事、实时事实、最新 API 时强制联网，不靠过期记忆瞎猜
- 🔗 **链接理解（按需）**：只有在被动触发且确实需要时，才抓取 URL 内容；推文解析失败仍可根据原消息、引用和实际可见图片回复，不猜测未读正文
- 🖼️ **媒体理解（按需）**：图片、GIF、视频封面、贴纸、文件缩略图可按需解析
- 🎬 **视频链接理解**：YouTube 直接理解声音与画面；Bilibili 支持 BV/AV/短链接并读取字幕，无字幕时仅使用元数据
- 🌅 **早安问候**：`/nighty` 后 8 小时以上，下次发言会收到个性化早安
- 🎙️ **可选日语语音**：AivisSpeech コハク四种风格，偶尔卖萌、早晚安附带语音；学舌先译日语，可只发语音。[配置说明](docs/voice.zh-CN.md)
- 💔 **告白回应**：`/love` 或告白文本触发记忆驱动的好感度评分与傲娇回应
- ⚡ **被电反应**：`/shock` 支持强度与附带文本，模拟不同程度的炸毛反应
- 🎲 **掷骰子**：`/roll` 默认投 `1d20`，也支持 `NdM`；程序先立即报结果，再由 AI 接一句反应
- 🏷️ **昵称与记忆**：支持“叫我 XX”“记住 XXX”这类自然语言记忆更新
- 📔 **日记系统**：群聊观察会沉淀成每日猫娘日记，可自动发布
- ☁️ **词云系统**：运行期间会在中午、晚间和跨天生成本地词云，并附上活跃群友前五名；内置思源黑体完整 CJK 字体支持中日韩混排
- 🎨 **贴纸回复**：贴纸按 emoji 硬编码路由，可单独发送或作为结束动作
- 🔄 **沉默重试**：被明确触发时若模型想沉默，会重试并附加强制回复提示

## Tech Stack

| 层                  | 库                                                           |
| ------------------- | ------------------------------------------------------------ |
| Telegram Bot        | `grammy` v1                                                  |
| AI / LLM            | `ai` (Vercel AI SDK v6) + DeepSeek Flash                     |
| Gemini              | Gemini 3.5 Flash-Lite / 4 Hydrogen via Cloudflare AI Gateway |
| Search / Extraction | `@tavily/ai-sdk`                                             |
| Database            | `better-sqlite3`（统一 SQLite）                              |
| Text / Rendering    | `nodejieba` + `@napi-rs/canvas`                              |
| Runtime             | Node.js + TypeScript ESM                                     |
| Timezone            | `dayjs` (`Asia/Shanghai`)                                    |

## Project Layout

```text
src/
├── app.ts                      # 入口：初始化 bot / SQLite / diary / wordcloud / proactive / logging
├── configs/
│   └── env.ts                  # 环境变量读取与校验
├── handlers/
│   ├── index.ts                # 主消息处理器
│   ├── context.ts              # BotContext / RequestState
│   ├── constants.ts            # 常量
│   ├── match-command.ts        # 命令匹配
│   ├── extract-content.ts      # URL / 媒体提取
│   ├── reply-and-track.ts      # 回复并写入上下文
│   └── update-dedup.ts         # 更新去重
├── libs/
│   ├── ai.ts                   # 分类、生成、工具定义、媒体/链接读取
│   ├── system-prompt.ts        # system prompt / probe prompt / session context
│   ├── prompt-safety.ts        # prompt injection 防护与不可信数据净化
│   ├── conversation-buffer.ts  # 对话缓冲区
│   ├── proactive.ts            # 主动插话调度
│   ├── diary.ts                # 日记生成与发布链路
│   ├── wordcloud.ts            # 词云生成、渲染与发布
│   ├── database-backup.ts      # 每日加密 SQLite 备份
│   ├── format-telegram.ts      # Markdown → Telegram HTML
│   ├── stickers.ts             # emoji → file_id 贴纸路由
│   ├── telegram-image.ts       # Telegram 文件下载
│   ├── logger.ts               # pino + admin DM 通知
│   └── time.ts                 # 时区工具
├── services/
│   ├── database.ts             # SQLite 连接、schema 与迁移
│   ├── persistence.ts          # 用户、日记与 runtime 持久化
│   ├── local-wordcloud-store.ts # 统一 SQLite 中的词云消息与活跃榜统计
│   └── github.ts               # Hexo diary 推送
└── global.d.ts                 # 共享类型
```

详见 [架构文档](docs/architecture.zh-CN.md)。

## Quick Start

```bash
# 1. 安装依赖
npm ci

# 2. 配置环境变量
cp .env.example .env

# 3. 编译
npm run build

# 4. 运行
node dist/app.js
```

### Docker

**从旧版升级到 1.5.0 时先看 [v8 迁移指南](docs/memory-v8.zh-CN.md)**，不能直接靠下面的 `up` 完成重分类。新程序启动会升级 schema；首次空库安装不需要重分类旧事件。

准备好 `.env` 后，创建持久化目录并使用 Compose 构建：

```bash
mkdir -p data
docker compose up -d --build
docker compose logs -f nyarbot
```

统一数据库默认位于 `data/nyarbot.sqlite`，Compose 将整个 `data/` 目录持久化，且不挂载 Firebase 凭据。Compose 要求该目录预先存在，不会自动创建缺失的挂载源。更新代码后再次执行 `docker compose up -d --build`；停止服务使用 `docker compose down`。

## Commands & Interactions

详见 [命令与交互文档](docs/commands-and-interactions.zh-CN.md)。

| 命令                          | 说明                                                                       |
| ----------------------------- | -------------------------------------------------------------------------- |
| `/help`                       | 显示帮助                                                                   |
| `/love`                       | 向 bot 告白，触发好感度评分与傲娇回应                                      |
| `/shock`                      | 电 bot 一下，支持强度与附带文本                                            |
| `/stroke`                     | 抚摸 bot 一下，支持强度与附带文本                                          |
| `/roll [NdM]`                 | 掷骰子；默认 `1d20`，支持 1–20 颗、2–99999 面                              |
| `/nighty`                     | 晚安，8 小时后下次发言自动早安问候                                         |
| `/status`                     | bot 运行状态（仅管理员）                                                   |
| `/reset`                      | 清除对话缓冲与运行摘要，保留用户记忆、长期规则、事件库及概念表（仅管理员） |
| `/diary`                      | 生成今日日记预览（仅管理员，私聊）                                         |
| `/wordcloud [date]`           | 生成指定日期词云预览（仅管理员，私聊）                                     |
| `/diaryobs [date]`            | 列出结构化日记观察（仅管理员，私聊）                                       |
| `/diaryshow <id>`             | 查看单条日记观察（仅管理员，私聊）                                         |
| `/diaryedit <id> <json>`      | 修改日记观察（仅管理员，私聊）                                             |
| `/diaryretract <id> [reason]` | 撤回日记观察（仅管理员，私聊）                                             |
| `/diaryregen [date]`          | 重新生成预览，不保存或发布（仅管理员，私聊）                               |
| `/diaryretry [YYYY-MM-DD]`    | 失败后补生成、保存并正式发布，默认昨天；不覆盖已保存日记（仅管理员，私聊） |

| 场景          | 触发方式                                             |
| ------------- | ---------------------------------------------------- |
| 聊天          | `@nyarbot` 或回复她的消息                            |
| 告白          | 说「我喜欢你」「我们结婚吧」等（需 `@` 或回复）      |
| 设置昵称      | 跟她说「叫我 XX」                                    |
| 记录记忆      | 跟她说「记住 XXX」                                   |
| 分享链接      | 直接发链接（被动触发时按需抓取）                     |
| 发图片 / 贴纸 | 直接发送（被动触发时按需解析媒体）                   |
| 日记记录      | 优先使用 `writeDiary` 观察，缺失时回退到持久化群事件 |

## 用户记忆

- 昵称、时区属于基础档案；普通回复不默认加载用户记忆，由模型按需调用 `recallMemory`，读取工具结果后再回复。
- 记忆独立保存在 SQLite `user_memory_records`，包含发生/记录时间、重要性（1–5）、置信度、类别、可选原话与机器人感受、标签、来源和有效期。事实、推测与感受分开保存。
- 检索支持本地中文分词与 SQLite 字面关键词匹配，以及可选的语义混合检索；`hybrid` 融合字面与向量排名，向量不可用时回退关键词，`shadow` 不改变关键词结果。近期检索仅按记录时间排序。每轮最多查询两次，每次最多五条，返回文本总预算 5000 字符；无命中不拿无关旧记忆补位。
- 早安仍专门读取最近三条有效记忆；`/love` 和告白回复读取最近最多十条。晚安只使用已保存的昵称。
- 保存时超过 60 条或 16000 字符的预算后触发事务内压缩，目标不超过 48 条、12000 字符：淘汰失效记录、时间未知且重要性最低的旧记忆，以及记录超过 7/30/90 天的重要性 1/2/3 记忆；剩余记录按重要性、时间保留。4–5 级不单纯因年久被清理，但仍受总预算限制。不再让模型任意合并事实，精确重复写入也不刷新时间或提高重要性。
- 纠正使用记忆 ID 建立修订关系；遗忘按 ID 删除整条修订链。不会删除历史聊天、已生成日记或已有备份中的副本。
- 当前代码启动时将数据库 schema 升级到 v8；从 v7 升级前必须先阅读迁移指南，旧事件先归档，需另行显式重分类。旧字符串用户记忆仍保留原文，时间未知、重要性为 1，可检索但不进入近期列表。v8 不改变群友记忆保留规则。

### 自身经历、概念与授权设定

> 1.5.x 使用 SQLite v8；现有生产已完成 v8 重分类，升级 1.5.1 不重复迁移。旧 v7 安装仍须先按迁移指南停写、备份及核验；版本徽章不是部署成功凭证。

- 自身经历保存压缩后仍需要接续的猫的背景、承诺与持续话题；同一经历更新阶段，区分剧情／现实、生命周期／有效性。群友近况仍归用户记忆，普通观察适合时写日记。
- 已接受经历与阶段不因结束、沉默、180 天或旧 20 条容量淘汰。当前提示最多 8 条／1200 字符，不是存储上限；达到写入保护线时拒绝写入，不静默删历史。
- `recallMemory target=bot/user/concept/mixed` 按需召回；问猫自身历史优先 bot，包括已结束经历，即便提示没列出。`searchEvents`／`searchConcepts` 保留兼容。
- 特殊说法和群内简称通过 `searchConcepts` 查询，保留来源和适用语境，避免把「午自助」等已解释概念再次当成陌生词。
- 复用现有混合检索服务，但事件、概念与群友记忆分别管理，不索引群聊原文、日记或运行摘要。
- `/reset` 保留持久经历、概念、用户记忆和规则，并阻止旧任务写回；旧背景不能自行触发主动发言。
- 核心设定变更走 `bot_rules` 授权补丁，可补充／覆盖对应槽位；已有槽位须显式替换。历史经历不能产生设定授权。
- [运行契约](docs/event-concept-memory.zh-CN.md) · [v8 分类、迁移与回滚](docs/memory-v8.zh-CN.md) · [教学：自身经历、概念与会话连续性](https://yinyanfr.github.io/nyarbot/event-concept-memory/)

**升级前请先备份数据库并暂停写入完成迁移。** 关闭混合检索不需要回滚数据库；v7 程序不能打开 v8，不能只回退镜像。有新增业务数据时先保全并制定兼容迁移，不默认恢复旧快照覆盖。恢复工具可校验旧版本备份，但新程序启动仍会执行 schema 升级。

## Configuration

详见 [配置文档](docs/configuration.zh-CN.md)。

| 变量                          | 必填 | 说明                                         |
| ----------------------------- | ---- | -------------------------------------------- |
| `BOT_API_KEY`                 | ✅   | Telegram Bot Token                           |
| `BOT_USERNAME`                | ✅   | Bot 用户名（必须与 Telegram 实际用户名一致） |
| `TG_GROUP_ID`                 | ✅   | 目标群组 ID（bot 只在此群工作）              |
| `TG_ADMIN_UID`                | ✅   | 管理员 Telegram 用户 ID                      |
| `DEEPSEEK_API_KEY`            | ✅   | DeepSeek API Key                             |
| `TAVILY_API_KEY`              | ✅   | Tavily Search API Key                        |
| `CF_AIG_TOKEN`                | ✅   | Cloudflare AI Gateway Token                  |
| `CF_ACCOUNT_ID`               | ✅   | Cloudflare Account ID                        |
| `BOT_PERSONA_NAME`            | ❌   | 机器人对话名，默认 `にゃる`                  |
| `BOT_PERSONA_FULL_NAME`       | ❌   | 机器人全名，默认 `晴海猫月`                  |
| `BOT_PERSONA_READING`         | ❌   | 名字读音标注，默认 `はるみ にゃる`           |
| `GITHUB_TOKEN`                | ❌   | GitHub PAT，用于推送日记到 Hexo 博客         |
| `GITHUB_REPO`                 | ❌   | GitHub 仓库名，格式 `owner/repo`             |
| `TG_DIARY_CHANNEL_ID`         | ❌   | 自动日记全文推送频道 ID                      |
| `DATABASE_PATH`               | ❌   | 统一 SQLite 路径，默认 `data/nyarbot.sqlite` |
| `DATABASE_BACKUP_PASSPHRASE`  | ✅   | SQLite 备份加密口令，至少 20 字符            |
| `DATABASE_BACKUP_SCHEDULE`    | ❌   | 每日备份时间，默认 `03:30`（`APP_TIMEZONE`） |
| `DATABASE_BACKUP_PATH`        | ❌   | 本地加密备份目录，默认 `data/backups`        |
| `WORDCLOUD_CHECK_INTERVAL_MS` | ❌   | 词云发布时段检查间隔，默认 `60000`           |

## Wordcloud Notes

- 词云消息与其他持久化数据位于同一个 SQLite 数据库。
- 仅统计活人消息；bot 自身和其他 bot 不参与词云和活跃榜。
- 命令消息不会进入词云；如果一条普通消息后来被编辑成命令，会从本地词云库删除。
- 编辑消息按同一 `message_id` 覆盖，词云使用最终文本。
- 转发消息会计入活跃榜和 `messageCount`，但不会进入词云正文。
- 运行期间，同日词云会在 12:00–17:59 尝试中午场、18:00 后尝试晚间场；错过的中午场不补发。00:02 后发布昨日最终版并支持重启补发。
- 昨日最终词云会复用于日记频道配图和博客 `index_img`；图片与 Markdown 通过一次 Git Data API commit 提交。
- 同一条消息里同一个词无论出现多少次，只按 1 次计数。
- 词云渲染内置完整 Source Han Sans 可变字体，保证简中、繁中、日文、韩文都不会退化成方块字。
- 默认排版会优先把高频词压在中心骨架上，少量短中文词可竖排来补空隙；同时会过滤明显负面词与部分单字虚词（如 `的`、`和`、`把`、`被`、`吧`）。

## Development

详见 [开发文档](docs/development.zh-CN.md)。

```bash
npm run typecheck  # TypeScript 类型检查
npm run lint       # ESLint 检查
npm run format     # Prettier 格式化
npm run build      # 编译 src/ → dist/
```

保存时通过 Husky + lint-staged 自动运行 Prettier 和 ESLint。

## Documentation

- [从 nyarbot 学 AI 应用工程](https://yinyanfr.github.io/nyarbot/) — 用真实代码理解 Agent、Harness、MCP 和 RAG
- [架构文档](docs/architecture.zh-CN.md)
- [Prompt XML Schema](docs/prompt-xml-schema.md)
- [配置文档](docs/configuration.zh-CN.md)
- [命令与交互](docs/commands-and-interactions.zh-CN.md)
- [开发文档](docs/development.zh-CN.md)
- [数据库迁移与备份维护](docs/database-maintenance.zh-CN.md)
- [记忆 v8：设定、经历、重分类与回滚](docs/memory-v8.zh-CN.md)
- [管理网站：登录、权限、操作与部署](docs/admin-web.zh-CN.md)

English docs:

- [Architecture](docs/architecture.md)
- [Configuration](docs/configuration.md)
- [Commands & Interactions](docs/commands-and-interactions.md)
- [Development](docs/development.md)

## Release Notes

- 当前版本：[`1.5.1`](CHANGELOG.md)，后台按 v8 数据边界分栏，独立展示自身经历、群内概念、授权设定与迁移档案，修复经历误选内部表和设定时间列。部署与回滚见 [1.5.1 指南](docs/release-1.5.1.zh-CN.md)。
- 记忆 v8 已通过 [PR #32](https://github.com/yinyanfr/nyarbot/pull/32) 合并并部署；当时未创建 1.5.0 tag／Release。最终 CI、扫描、部署结果及未完成的真实模型／登录／语音验收以对应 PR／部署记录为准。
- 本次升级重建机器人与管理网站，先停写并迁移 v7 → v8；保留 Engine、broker、worker 与共享服务，不改变 CodeAct 禁网及附件预算。[部署与安全边界](docs/long-memory-codeact.zh-CN.md) · [教学：安全管理面](https://yinyanfr.github.io/nyarbot/admin-web/)

## Disclaimer

这是个人项目。bot 的行为、人设、尺度和群规适配都偏强定制；如果你选择运行或互动，请自行甄别。
