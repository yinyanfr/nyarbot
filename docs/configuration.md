# Configuration

## Optional management website (1.3.0)

Disabled by default. Append `compose.admin.yaml` to enable the bot's private RPC with `ADMIN_SOCKET_PATH`, `ADMIN_SOCKET_KEY_FILE` and `ADMIN_AUDIT_PATH`. The website uses `WEB_ORIGIN=https://nyar.yinyan.fr`, loopback port `20911` and existing Nginx TLS. Administrator identity remains `TG_ADMIN_UID`; ordinary Telegram users only see a placeholder. Use an independent random RPC key, never the Bot Token. See the [setup, permissions and backup guide (Chinese)](admin-web.zh-CN.md).

## Optional Japanese voice (1.2.0)

Leave `AIVISSPEECH_URL` empty to disable voice (default). On Mac use the GUI API at `http://127.0.0.1:10101` and optionally set `VOICE_FFMPEG_PATH=/opt/homebrew/bin/ffmpeg` (default: `ffmpeg`). Docker appends `compose.voice.yaml` after existing overlays. See the [voice guide](voice.zh-CN.md) for fixed Kohaku styles, installation, attribution and limits, and the [release/rollback runbook](release-1.2.0.zh-CN.md).

Stable `send_voice` only registers an intent. Normal speech still requires `send_message`; only a current explicit repeat-after-me request may use voice alone.

## Environment Variables

All configuration is via `.env` (gitignored). Template at `.env.example`.

| Variable                     | Required | Description                                                                         |
| ---------------------------- | -------- | ----------------------------------------------------------------------------------- |
| `BOT_API_KEY`                | ✅       | Telegram Bot Token from [@BotFather](https://t.me/BotFather)                        |
| `BOT_PERSONA_NAME`           | ❌       | Persona display name in prompts/help text (default: `にゃる`)                       |
| `BOT_PERSONA_FULL_NAME`      | ❌       | Persona full name (default: `晴海猫月`)                                             |
| `BOT_PERSONA_READING`        | ❌       | Persona reading annotation (default: `はるみ にゃる`)                               |
| `TG_ADMIN_UID`               | ✅       | Admin user ID for private status/reset, diary/observation, and wordcloud commands   |
| `TG_GROUP_ID`                | ✅       | Target group ID; other chats are ignored except supported admin DMs                 |
| `DEEPSEEK_API_KEY`           | ✅       | DeepSeek API key ([platform.deepseek.com](https://platform.deepseek.com))           |
| `TAVILY_API_KEY`             | ✅       | Tavily API key for web search and URL extraction ([tavily.com](https://tavily.com)) |
| `CF_AIG_TOKEN`               | ✅       | Cloudflare AI Gateway token for Gemini calls                                        |
| `CF_ACCOUNT_ID`              | ✅       | Cloudflare account ID for AI Gateway                                                |
| `BILIBILI_SESSDATA`          | ❌       | Bilibili login cookie for reliable subtitle access                                  |
| `BILIBILI_BILI_JCT`          | ❌       | Bilibili CSRF cookie; configure together with the other Bilibili credentials        |
| `BILIBILI_DEDEUSERID`        | ❌       | Bilibili user ID cookie; configure together with the other Bilibili credentials     |
| `BOT_USERNAME`               | ✅       | Telegram bot username (required; used for mention matching)                         |
| `GITHUB_TOKEN`               | ❌       | GitHub PAT for pushing diaries to Hexo blog (format `ghp_...`)                      |
| `GITHUB_REPO`                | ❌       | GitHub repo in `owner/repo` format (e.g., `yinyanfr/nyarbot-diary`)                 |
| `TG_DIARY_CHANNEL_ID`        | ❌       | Channel ID for full diary publishing, including the wordcloud image when available  |
| `DATABASE_PATH`              | ❌       | Unified SQLite database path (default: `data/nyarbot.sqlite`)                       |
| `DATABASE_BACKUP_PASSPHRASE` | ✅       | Encryption passphrase for SQLite backups; must be 20–1024 characters                |
| `DATABASE_BACKUP_SCHEDULE`   | ❌       | Daily backup time in `APP_TIMEZONE`, 24-hour `HH:mm` (default: `03:30`)             |
| `DATABASE_BACKUP_PATH`       | ❌       | Local encrypted backup directory (default: `data/backups`)                          |
| `LOG_LEVEL`                  | ❌       | Pino log level (default: `info`)                                                    |
| `PORT`                       | ❌       | Unused (long polling, no webhook server)                                            |

Additional optional envs with defaults:

- `DEEPSEEK_BASE_URL` (`https://api.deepseek.com`)
- `CF_AIG_GATEWAY` (`gem`)
- `BILIBILI_REQUEST_TIMEOUT_MS` (`10000`), `BILIBILI_RATE_LIMIT_MS` (`500`),
  `BILIBILI_CACHE_SIZE` (`100`)
- `VIDEO_READ_TIMEOUT_MS` (`120000`), `VIDEO_TRANSCRIPT_MAX_CHARS` (`20000`)
- `GITHUB_API_BASE` (`https://api.github.com`)
- `GITHUB_API_VERSION` (`2022-11-28`)
- `APP_TIMEZONE` (`Asia/Shanghai`, validated as IANA timezone at startup)
- `LOG_APP_NAME`, `ADMIN_DM_MIN_INTERVAL_MS`
- `CONVERSATION_BUFFER_PATH`, `BUFFER_SAVE_INTERVAL_MS`
- `BOT_MESSAGE_DELAY_MS`
- Runtime/debounce/abuse/compaction:
  `RUNTIME_INITIAL_DELAY_MS` (default 5000),
  `RUNTIME_TYPING_EXTEND_MS` (5000),
  `RUNTIME_MAX_DELAY_MS` (30000),
  `RUNTIME_QUIET_WINDOW_MS` (30000),
  `RUNTIME_HOT_CHAT_THRESHOLD` (10),
  `RUNTIME_QUIET_DURATION_MS` (180000),
  `RUNTIME_USER_BURST_WINDOW_MS` (30000),
  `RUNTIME_USER_BURST_THRESHOLD` (8; cooldown only after exceeding this many identical explicit requests),
  `RUNTIME_USER_COOLDOWN_MS` (60000),
  `RUNTIME_MAX_CONTEXT_EST_TOKENS` (12000),
  `RUNTIME_WORKING_WINDOW_EST_TOKENS` (4000),
  `RUNTIME_MAX_RECENT_EVENTS` (120),
  `RUNTIME_RETAIN_RECENT_EVENTS` (40)
- Harassment detection counts only repeated explicit bot triggers, normalizing case, whitespace and punctuation while distinguishing attachments, URLs and reply targets. Ordinary chat, diverse requests and bulk media/link sharing never cause cooldowns or disable search/media tools. A new cooldown sends one notice; further triggers do not extend it, and ordinary sharing remains accepted.
- The configured admin, Telegram group owner/admins and anonymous admins sending as the group are exempt. Telegram admin identities are cached for 60 seconds; lookup failure skips only harassment checks for 15 seconds, never granting command permissions. Delivery deduplication, file safety and existing task budgets remain unchanged.
- Legacy `RUNTIME_DUPLICATE_TEXT_WINDOW_MS`, `RUNTIME_URL_FLOOD_*` and `RUNTIME_MEDIA_FLOOD_*` settings remain readable for compatibility but no longer restrict messages or tools.
- `PROACTIVE_CHECK_INTERVAL_MS`, `PROACTIVE_WINDOW_MS`, `PROACTIVE_MESSAGE_DELAY_MS`,
  `PROACTIVE_MAX_FAILURES`, `PROACTIVE_COOLDOWN_HIGH_MS`,
  `PROACTIVE_COOLDOWN_MEDIUM_MS`, `PROACTIVE_COOLDOWN_LOW_MS`,
  `PROACTIVE_MEDIUM_MESSAGE_THRESHOLD` (3), `PROACTIVE_HIGH_MESSAGE_THRESHOLD` (7).
  Set `PROACTIVE_CONFIG_PATH=data/proactive.json` for [live JSON overrides](./configuration.zh-CN.md#运行中调整主动发言).
- `DIARY_CHECK_INTERVAL_MS`
- `WORDCLOUD_CHECK_INTERVAL_MS` (`60000`)

`DATABASE_BACKUP_PASSPHRASE` is required at startup. Store it separately from both the database and encrypted archives; losing it makes the backups unrecoverable.

## Unified SQLite Storage

- Production persistence is implemented by `src/services/database.ts` and `src/services/persistence.ts`; it does not initialize Firebase Admin or contact Firestore.
- `DATABASE_PATH` defaults to `data/nyarbot.sqlite` and contains users, memories, diaries, runtime events/turns/state/compactions, and wordcloud tables.
- The wordcloud pipeline uses this same database.
- Generated PNG artifacts are stored in `wordcloud-artifacts/` next to the SQLite database.
- `WORDCLOUD_CHECK_INTERVAL_MS` drives noon, evening, and post-rollover publication checks, not only midnight generation.
- Only the most recent 10 days of messages are retained.
- Only human users count; the bot itself and other bots are excluded.
- Command messages do not enter the wordcloud store. If a normal message is later edited into a command, it is removed from the local wordcloud database.
- Edited messages overwrite by the same `message_id`, so the wordcloud always uses the final text.
- Forwarded messages still count for the activity leaderboard and preview `messageCount`, but are excluded from the wordcloud body itself.
- Repeated occurrences of the same token inside one message count once.
- Rendering ships with a bundled full Source Han Sans variable font for Simplified Chinese, Traditional Chinese, Japanese, and Korean.

## Long-term Memory Search

Clearly phrased requests about the speaker's own past trigger a lookup before the reply. References to earlier preferences or agreements prompt a lookup if recent context is insufficient. Ordinary chat does not automatically retrieve long-term memories.

- `MEMORY_SEARCH_MODE`: `off` (default, keyword search), `shadow` (compare keyword and hybrid rankings, but return only keyword results), or `hybrid` (return combined results).
- `MEMORY_EMBEDDING_URL`: full URL of a private, self-hosted [Ollama embedding endpoint](https://docs.ollama.com/api/embed), e.g. `http://ollama:11434/api/embed`. Required for `shadow` and `hybrid`. Do not use a public endpoint or publish the service port.
- `MEMORY_EMBEDDING_MODEL`: local model tag, default `bge-m3:567m`. Pull it on the Ollama host first. Increase `MEMORY_EMBEDDING_REVISION` (default `1`) when replacing weights behind the same tag so vectors are rebuilt.

SQLite stores rebuildable vectors for active memories. Indexing sends only memory text and tags; queries send only the search phrase. Chat history and diaries are not indexed. Recent-mode queries and greetings are unchanged. If the endpoint is too slow or unavailable, retrieval falls back to keywords. Start in `shadow`, measure recall and latency on redacted fixtures, then enable `hybrid` if it improves results. Set `off` to revert search without restoring the database.

## Backups and Firebase Maintenance

At the default schedule, the bot creates an online SQLite snapshot daily at 03:30 in `APP_TIMEZONE`, compresses and encrypts it with `DATABASE_BACKUP_PASSPHRASE`, stores it under `DATABASE_BACKUP_PATH`, and sends it to `TG_ADMIN_UID`. Local archives use names like `nyarbot-20260812T193000Z.sqlite.gz.enc`; the newest seven are retained. A failed upload is reported by admin DM and retried after 15 minutes.

Production has no Firebase dependency or runtime credential mount. The gitignored `src/services/serviceAccountKey.json` is needed only before cutover by the independent `tools/firestore-to-sqlite` maintenance utility. See [Database Migration & Backup Maintenance](database-maintenance.md) for the one-shot command, checks, rollback, and restore procedure.

## DeepSeek Models

The bot uses only `deepseek-flash`, with two call modes:

| Model            | Thinking                                                          | Usage                                                           |
| ---------------- | ----------------------------------------------------------------- | --------------------------------------------------------------- |
| `deepseek-flash` | Disabled (`thinking: {type: "disabled"}`)                         | All normal calls, including every chat tier, probes, and vision |
| `deepseek-flash` | High (`thinking: {type: "enabled"}` + `reasoning_effort: "high"`) | One-shot `startSubagent` advisors only                          |

DeepSeek Flash defaults to high thinking, so a custom `fetch` wrapper explicitly disables it for every normal request. Base URL is configurable via `DEEPSEEK_BASE_URL` (default `https://api.deepseek.com`, no `/v1` suffix).

Reply-facing DeepSeek calls reserve 12 seconds for the initial attempt. Network/timeouts, 401–403, 408/409/429, and 5xx switch a reply to Gemini 3.5 Flash-Lite before any DeepSeek tool call, after which that reply stays on Gemini. Classification, advisors, URL extraction, compaction, and background memory compression remain DeepSeek-only.

## Cloudflare AI Gateway

Gemini calls are routed through Cloudflare AI Gateway for caching and observability. Gateway name is configurable via `CF_AIG_GATEWAY` (default `gem`); account ID (`CF_ACCOUNT_ID`) and API token (`CF_AIG_TOKEN`) must be set in `.env`.

- `gemini-3.5-flash-lite` through the native Google provider adapter: unavailable-DeepSeek reply fallback and full-diary notification copy. The native adapter preserves Gemini thought signatures across tool steps.
- `google-ai-studio/gemini-4-hydrogen`: midnight diary generation and admin `/diary` previews, still through Cloudflare AI Gateway.

YouTube video understanding also uses Cloudflare AI Gateway with `gemini-3.5-flash-lite`. A restricted AI SDK URL-passthrough hook preserves the public YouTube URL as Gemini `fileData` even though the gateway wrapper does not advertise native URL support. The bot process does not contact Google directly or download the video, and each call accepts one video.

Bilibili reading accepts BV URLs, legacy `av<number>` URLs, and `b23.tv` short links. Legacy AV IDs are resolved to BV IDs through Bilibili's public view API before the pinned local `@xzxzzx/bilibili-mcp` process calls only `get_video_transcript` and `get_video_metadata`. No download or account mutation tools are exposed. If subtitles are unavailable, the result contains metadata only. Login cookies are optional for public metadata but normally required for reliable subtitles.

Full Telegram images and current text are sent together in one DeepSeek user message; accepted formats are JPEG, PNG, GIF, and WebP. Thumbnail and on-demand media descriptions are cached only in-process and are not persisted in SQLite.

## Tool-Call Architecture

The bot uses `generateText()` (not streaming) with the following tools exposed to the model:

| Tool                    | Purpose                                                                          |
| ----------------------- | -------------------------------------------------------------------------------- |
| `send_message`          | Send a message to the group — the only way to speak                              |
| `dismiss`               | Choose not to reply (binary speak/silence choice)                                |
| `saveMemory`            | Record a memory about a group member (uid validated)                             |
| `setNickname`           | Set/update a group member's preferred nickname                                   |
| `deleteMemory`          | Remove a specific memory about a group member                                    |
| `sendSticker`           | Select a sticker by emoji from the hardcoded pack; invalid emoji cancels sending |
| `writeDiary`            | Record an observational note about the conversation                              |
| `webSearch`             | Tavily search; disabled by runtime flood protection by returning a reason        |
| `describeTelegramMedia` | Inspect current-turn Telegram media on demand                                    |
| `fetchUrlContent`       | Fetch current-turn URLs on demand                                                |
| `readVideo`             | Read YouTube through native Gemini, or Bilibili subtitles with metadata fallback |
| `startSubagent`         | One-shot helper for URL/media/technical research; cannot send group messages     |

Tool schema is kept stable for KV-cache friendliness. When `needsSearch=true`, late binding adds a mandatory search hint; if the model sends without `webSearch`, the turn retries once.

Multi-step tool calling uses `stopWhen: stepCountIs(5)` to allow up to 5 steps (initial call + 4 tool-call rounds).
