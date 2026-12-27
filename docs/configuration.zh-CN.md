# 配置

## 环境变量

### 可选管理网站（1.3.0）

默认不开启；`compose.admin.yaml` 为机器人设置 `ADMIN_SOCKET_PATH`、`ADMIN_SOCKET_KEY_FILE` 和 `ADMIN_AUDIT_PATH`，并为网站设置 `WEB_ORIGIN=https://nyar.yinyan.fr`。网站只绑定 `127.0.0.1:20911`，经现有 Nginx 提供 HTTPS；管理员沿用 `TG_ADMIN_UID`。密钥必须独立随机生成，不复用 Bot Token。BotFather `/setdomain`、网站数据目录、会话与审计备份及权限详见[管理网站指南](admin-web.zh-CN.md)。

### 可选日语语音（1.2.0）

`AIVISSPEECH_URL` 留空默认禁用；Mac GUI 使用 `http://127.0.0.1:10101`。`VOICE_FFMPEG_PATH` 默认 `ffmpeg`，Mac 可设 `/opt/homebrew/bin/ffmpeg`。Docker 最后追加 `compose.voice.yaml`，使用私有 Engine 和镜像内编码器。固定コハク四风格、安装与署名见[语音指南](voice.zh-CN.md)；发布前扫描与回滚见[发布指南](release-1.2.0.zh-CN.md)。

稳定工具 `send_voice` 只登记日语语音意图；正常回复仍须 `send_message`，仅当前明确学舌可以纯语音。

### 复用现有自建 Telegram Bot API

默认仍使用官方 API。设置 `TELEGRAM_API_ROOT` 可切换 HTTP(S) 端点；本地模式还需配置 `TELEGRAM_LOCAL_FILE_DIRECTORY`，将 Bot API 数据目录以相同绝对路径只读挂载，以支持图片读取。只允许读取当前 Token 对应目录内的文件，图片上限仍为 10 MiB。

服务器可使用 `docker compose -f compose.yaml -f compose.local-api.yaml up --build -d` 复用 twprevbot 的服务；后续重建、查看状态和日志也应使用这两个文件。默认复用外部网络 `twprevbot_default` 与 `../twprevbot/data/telegram-bot-api`，可分别通过 `TELEGRAM_API_NETWORK`、`TELEGRAM_API_DATA_PATH` 覆盖。通过附加组 `TELEGRAM_API_DATA_GID`（默认 `101`，需与服务数据目录所属组一致）读取共享文件，不修改原目录权限。不会启动或重启 twprevbot，不对公网开放 Bot API 端口。

迁移前停止 nyarbot，并对官方 API 调用 `logOut`（不要把含 Token 的 URL 写入终端历史或日志）。确认退出后再启动本地实例，避免云端/本地会话冲突；退出后至少 10 分钟不能切回官方云端。若退出请求超时，不能视为成功，需验证本地能正常接收新消息后才确认迁移完成。不要调用 `drop_pending_updates` 丢弃积压消息。

所有配置通过 `.env` 文件（已 gitignore）。模板在 `.env.example`。

| 变量                         | 必填 | 说明                                                                        |
| ---------------------------- | ---- | --------------------------------------------------------------------------- |
| `BOT_API_KEY`                | ✅   | Telegram Bot Token（来自 [@BotFather](https://t.me/BotFather)）             |
| `BOT_PERSONA_NAME`           | ❌   | 人设显示名（用于提示词/帮助文案，默认：`にゃる`）                           |
| `BOT_PERSONA_FULL_NAME`      | ❌   | 人设全名（默认：`晴海猫月`）                                                |
| `BOT_PERSONA_READING`        | ❌   | 人设读音标注（默认：`はるみ にゃる`）                                       |
| `TG_ADMIN_UID`               | ✅   | 管理员 ID，用于私聊状态/重置、日记观察管理和词云命令                        |
| `TG_GROUP_ID`                | ✅   | 目标群组 ID；其他聊天被忽略，但支持的管理员私聊命令除外                     |
| `DEEPSEEK_API_KEY`           | ✅   | DeepSeek API key（[platform.deepseek.com](https://platform.deepseek.com)）  |
| `TAVILY_API_KEY`             | ✅   | Tavily API key，用于网页搜索和 URL 提取（[tavily.com](https://tavily.com)） |
| `CF_AIG_TOKEN`               | ✅   | Cloudflare AI Gateway token，用于 Gemini 调用                               |
| `CF_ACCOUNT_ID`              | ✅   | Cloudflare 账户 ID，用于 AI Gateway                                         |
| `BILIBILI_SESSDATA`          | ❌   | Bilibili 登录 Cookie，用于可靠获取字幕                                      |
| `BILIBILI_BILI_JCT`          | ❌   | Bilibili CSRF Cookie，需与其他 Bilibili 凭据一起配置                        |
| `BILIBILI_DEDEUSERID`        | ❌   | Bilibili 用户 ID Cookie，需与其他 Bilibili 凭据一起配置                     |
| `BOT_USERNAME`               | ✅   | Telegram bot 用户名（必填，用于 @提及匹配）                                 |
| `GITHUB_TOKEN`               | ❌   | GitHub PAT，用于推送日记到 Hexo 博客（格式 `ghp_...`）                      |
| `GITHUB_REPO`                | ❌   | GitHub 仓库名，格式 `owner/repo`（如 `yinyanfr/nyarbot-diary`）             |
| `TG_DIARY_CHANNEL_ID`        | ❌   | 完整日记推送频道 ID；有词云时会一并发送                                     |
| `DATABASE_PATH`              | ❌   | 统一 SQLite 数据库路径（默认：`data/nyarbot.sqlite`）                       |
| `DATABASE_BACKUP_PASSPHRASE` | ✅   | SQLite 备份加密口令，长度必须为 20–1024 字符                                |
| `DATABASE_BACKUP_SCHEDULE`   | ❌   | 基于 `APP_TIMEZONE` 的每日备份时间，24 小时 `HH:mm`（默认：`03:30`）        |
| `DATABASE_BACKUP_PATH`       | ❌   | 本地加密备份目录（默认：`data/backups`）                                    |
| `LOG_LEVEL`                  | ❌   | Pino 日志级别（默认：`info`）                                               |
| `PORT`                       | ❌   | 未使用（长轮询模式，无 webhook 服务器）                                     |

其他可选变量（带默认值）：

- `DEEPSEEK_BASE_URL`（`https://api.deepseek.com`）
- `CF_AIG_GATEWAY`（`gem`）
- `BILIBILI_REQUEST_TIMEOUT_MS`（`10000`）、`BILIBILI_RATE_LIMIT_MS`（`500`）、
  `BILIBILI_CACHE_SIZE`（`100`）
- `VIDEO_READ_TIMEOUT_MS`（`120000`）、`VIDEO_TRANSCRIPT_MAX_CHARS`（`20000`）
- `GITHUB_API_BASE`（`https://api.github.com`）
- `GITHUB_API_VERSION`（`2022-11-28`）
- `APP_TIMEZONE`（`Asia/Shanghai`，启动时会校验 IANA 时区，非法值直接报错）
- `LOG_APP_NAME`、`ADMIN_DM_MIN_INTERVAL_MS`
- `CONVERSATION_BUFFER_PATH`、`BUFFER_SAVE_INTERVAL_MS`
- `BOT_MESSAGE_DELAY_MS`
- Runtime/debounce/abuse/compaction：
  `RUNTIME_INITIAL_DELAY_MS`（默认 5000）、
  `RUNTIME_TYPING_EXTEND_MS`（5000）、
  `RUNTIME_MAX_DELAY_MS`（30000）、
  `RUNTIME_QUIET_WINDOW_MS`（30000）、
  `RUNTIME_HOT_CHAT_THRESHOLD`（10）、
  `RUNTIME_QUIET_DURATION_MS`（180000）、
  `RUNTIME_USER_BURST_WINDOW_MS`（30000）、
  `RUNTIME_USER_BURST_THRESHOLD`（8，同一用户在窗口内重复直接呼叫猫的同一请求，超过才冷却）、
  `RUNTIME_USER_COOLDOWN_MS`（60000）、
  `RUNTIME_MAX_CONTEXT_EST_TOKENS`（12000）、
  `RUNTIME_WORKING_WINDOW_EST_TOKENS`（4000）、
  `RUNTIME_MAX_RECENT_EVENTS`（120）、
  `RUNTIME_RETAIN_RECENT_EVENTS`（40）
- 防骚扰只统计明确触发猫的重复请求；忽略大小写、空白和标点差异，但区分附件、链接及回复对象。不同请求、普通群聊、批量图片/音乐/文件/链接不触发限流，也不关闭媒体或搜索工具。触发冷却时仅提示一次，冷却内继续呼叫不延长处罚，普通聊天与分享照常接收。
- 配置管理员、Telegram 群主/管理员和以本群身份发言的匿名管理员豁免防骚扰；群管理员身份缓存 60 秒，查询失败时仅暂停防骚扰检查 15 秒，不授予任何管理命令权限。update/消息去重、权限检查、文件安全及原有任务资源预算仍保留。
- 旧 `RUNTIME_DUPLICATE_TEXT_WINDOW_MS`、`RUNTIME_URL_FLOOD_*`、`RUNTIME_MEDIA_FLOOD_*` 配置为兼容仍可读取，但不再用于限制正常消息、搜索或媒体。
- `PROACTIVE_CHECK_INTERVAL_MS`、`PROACTIVE_WINDOW_MS`、`PROACTIVE_MESSAGE_DELAY_MS`、
  `PROACTIVE_MAX_FAILURES`、`PROACTIVE_COOLDOWN_HIGH_MS`、
  `PROACTIVE_COOLDOWN_MEDIUM_MS`、`PROACTIVE_COOLDOWN_LOW_MS`、
  `PROACTIVE_MEDIUM_MESSAGE_THRESHOLD`（3）、`PROACTIVE_HIGH_MESSAGE_THRESHOLD`（7）
- `DIARY_CHECK_INTERVAL_MS`
- `WORDCLOUD_CHECK_INTERVAL_MS`（`60000`）

`DATABASE_BACKUP_PASSPHRASE` 是启动必填项。必须与数据库和加密归档分开保管；丢失口令后备份无法恢复。

### 运行中调整主动发言

设置 `PROACTIVE_CONFIG_PATH=data/proactive.json` 后，主动发言检查会读取该 JSON 文件。Docker 部署可直接在宿主机的 `data/` 下编辑它。文件优先于环境变量，省略字段或移除文件会回到环境变量及默认值；无效配置会保留上次有效值。

```json
{
  "proactiveCheckIntervalMs": 15000,
  "proactiveWindowMs": 180000,
  "proactiveMediumMessageThreshold": 3,
  "proactiveHighMessageThreshold": 7,
  "proactiveCooldownLowMs": 150000,
  "proactiveCooldownMediumMs": 120000,
  "proactiveCooldownHighMs": 90000
}
```

高活跃门槛必须大于中活跃门槛，检查间隔至少为 1000 毫秒。编辑文件后在下一次检查生效；修改 `.env` 则需重建容器。

## 统一 SQLite 存储

- 生产持久化由 `src/services/database.ts` 和 `src/services/persistence.ts` 实现，不初始化 Firebase Admin，也不访问 Firestore。
- `DATABASE_PATH` 默认是 `data/nyarbot.sqlite`，统一保存用户、记忆、日记、runtime events/turns/state/compactions 和词云表。
- 词云流水线使用同一个数据库。
- 生成的 PNG 保存在 SQLite 同目录的 `wordcloud-artifacts/`。
- `WORDCLOUD_CHECK_INTERVAL_MS` 同时驱动中午、晚间和跨天发布检查，不只是午夜生成。
- 只保留最近 10 天消息。
- 仅统计活人；bot 自身和其他 bot 都会被排除。
- 命令消息不会进入词云；如果普通消息后来被编辑成命令，会从本地词云库删除。
- 编辑消息按相同 `message_id` 覆盖，词云始终使用最终文本。
- 转发消息会计入活跃榜和预览 `messageCount`，但不会进入词云正文。
- 同一条消息里重复出现的同一个词只计 1 次。
- 词云渲染内置完整 Source Han Sans 可变字体，支持简中、繁中、日文、韩文。

## 长期记忆检索

明确询问自己的过往时，bot 会先查再答；提到以前的偏好、经历或约定时，如果当前聊天不足以回答，bot 会优先查。普通闲聊不会自动加载长期记忆。

- `MEMORY_SEARCH_MODE`：`off`（默认，只用关键词）、`shadow`（对比关键词与混合排序，但只返回关键词结果）、`hybrid`（返回混合结果）。
- `MEMORY_EMBEDDING_URL`：私有、自托管的 [Ollama embedding 接口](https://docs.ollama.com/api/embed)完整地址，例如 `http://ollama:11434/api/embed`。`shadow` 和 `hybrid` 必填。不要使用公开接口，也不要向公网暴露服务端口。
- `MEMORY_EMBEDDING_MODEL`：本地模型标签，默认 `bge-m3:567m`，需先在 Ollama 主机上拉取。同一标签下更换模型权重时，提高 `MEMORY_EMBEDDING_REVISION`（默认 `1`），让旧向量重新生成。

向量是 SQLite 中可重建的派生数据。索引只发送记忆正文和标签，查询只发送检索短语，不索引群聊原文或日记。按时间检索和早安逻辑不变；服务慢或不可用时退回关键词。先用 `shadow` 和脱敏样例评估召回与延迟，确认有改善后再启用 `hybrid`。设回 `off` 即可回退检索，无需恢复数据库。

## 备份与 Firebase 维护

默认情况下，bot 每天在 `APP_TIMEZONE` 的 03:30 创建在线 SQLite 快照，使用 `DATABASE_BACKUP_PASSPHRASE` 压缩加密，保存到 `DATABASE_BACKUP_PATH`，并发送给 `TG_ADMIN_UID`。本地文件名形如 `nyarbot-20260812T193000Z.sqlite.gz.enc`，保留最新七份。上传失败会通过管理员私聊报告，并在 15 分钟后重试。

生产环境不依赖 Firebase，也不挂载运行时凭据。已 gitignore 的 `src/services/serviceAccountKey.json` 只在切换前由独立的 `tools/firestore-to-sqlite` 维护工具使用。一次性命令、检查、回滚与恢复流程见[数据库迁移与备份维护](database-maintenance.zh-CN.md)。

## DeepSeek 模型

Bot 只使用 `deepseek-flash`，配置两种调用模式：

| 模型             | 思考模式                                                           | 用途                                                    |
| ---------------- | ------------------------------------------------------------------ | ------------------------------------------------------- |
| `deepseek-flash` | 禁用（`thinking: {type: "disabled"}`）                             | 所有普通调用，包括各对话 tier、分类、主动探测和图片理解 |
| `deepseek-flash` | high（`thinking: {type: "enabled"}` + `reasoning_effort: "high"`） | 仅一次性 `startSubagent` advisor                        |

DeepSeek Flash 默认启用 high 思考，因此普通模式必须通过自定义 `fetch` 包装器显式关闭。Base URL 可通过 `DEEPSEEK_BASE_URL` 配置（默认 `https://api.deepseek.com`，无 `/v1` 后缀）。

面向回复的 DeepSeek 快速路径预留 12 秒。网络/超时、401–403、408/409/429 和 5xx 会在 DeepSeek 尚未调用工具时把整轮回复切换到 Gemini 3.5 Flash-Lite，后续 step 继续使用 Gemini。分类、advisor、URL 抽取、compaction 和后台记忆压缩仍只使用 DeepSeek。

## Cloudflare AI Gateway

Gemini 调用通过 Cloudflare AI Gateway 路由，以获得缓存和可观测性。网关名称可通过 `CF_AIG_GATEWAY` 配置（默认 `gem`）；账户 ID（`CF_ACCOUNT_ID`）和 API token（`CF_AIG_TOKEN`）必须在 `.env` 中设置。

- 通过原生 Google provider adapter 调用 `gemini-3.5-flash-lite`：用于 DeepSeek 不可用时的回复回退和完整日记导读；原生 adapter 会在多步工具调用中保留 Gemini thought signature。
- `google-ai-studio/gemini-4-hydrogen`：午夜日记生成和管理员 `/diary` 预览，仍通过 Cloudflare AI Gateway。

YouTube 视频理解同样通过 Cloudflare AI Gateway 调用 `gemini-3.5-flash-lite`。由于 gateway wrapper 不会声明原生 URL 支持，这一路径使用受限的 AI SDK URL passthrough，把公开 YouTube URL 保留为 Gemini `fileData`。Bot 不会直连 Google API，也不会下载视频；每次调用只读取一个视频。

Bilibili 读取支持 BV 链接、遗留的 `av+数字` 链接和 `b23.tv` 短链接。AV ID 会先通过 Bilibili 公开 view API 转换成 BV ID，再由锁定版本的本地 `@xzxzzx/bilibili-mcp` 子进程调用 `get_video_transcript` 和 `get_video_metadata`。不会暴露下载或账号写操作；字幕不可用时仅返回元数据。公开元数据通常不要求 Cookie，但可靠字幕读取一般需要完整登录凭据。

Telegram 完整图片与当前文本直接组成同一个 DeepSeek user message；图片格式限制为 JPEG、PNG、GIF、WebP。缩略图和按需媒体描述只做当前进程会话缓存，不写入 SQLite。

## 工具调用架构

Bot 使用 `generateText()`（非流式）向模型暴露以下工具：

| 工具                    | 用途                                                      |
| ----------------------- | --------------------------------------------------------- |
| `send_message`          | 向群聊发送消息——说话的唯一方式                            |
| `dismiss`               | 选择不回复（二选一：说话/沉默）                           |
| `saveMemory`            | 记录关于群友的记忆（uid 已验证）                          |
| `setNickname`           | 设置/更新群友的昵称                                       |
| `deleteMemory`          | 删除关于群友的指定记忆                                    |
| `sendSticker`           | 通过 emoji 从硬编码贴纸表选择；无效 emoji 取消发送        |
| `writeDiary`            | 记录关于当前对话的观察笔记                                |
| `webSearch`             | Tavily 搜索；schema 固定，runtime flood 禁用时返回原因    |
| `describeTelegramMedia` | 按需查看当前轮 Telegram 媒体；主动/限流场景会返回禁用原因 |
| `fetchUrlContent`       | 按需抓取当前轮 URL；无 URL 或限流时返回原因               |
| `readVideo`             | 原生 Gemini 读取 YouTube；Bilibili 字幕优先、元数据降级   |
| `startSubagent`         | 一次性 helper，用于 URL/媒体/技术检索，不能直接发群消息   |

工具 schema 尽量保持稳定以利于 KV cache。当 `needsSearch=true` 时，late-binding 会追加 mandatory search；如果模型未搜索却准备发送，会自动重试一次。

多步工具调用使用 `stopWhen: stepCountIs(5)` 允许最多 5 步（初始调用 + 4 轮工具调用）。
