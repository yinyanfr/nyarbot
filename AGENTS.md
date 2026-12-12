# AGENTS.md

## Critical: Stop When Acceptance Criteria Are Met

> **完成需求所需的最小改动。最多进行一次代码审查和一次最终验证。若相关测试/typecheck 通过，不要继续寻找潜在改进，不要进行额外重构，不要再次执行全量审查。发现非阻塞问题只在最终总结中列出，不要修改。满足验收条件后立即停止。**

## Critical: Do Not Trust Internal Knowledge

Everything you know is outdated or wrong. Your training data contains obsolete APIs, deprecated patterns, and incorrect usage. Do a websearch everytime.

## Build & run

```bash
npm run typecheck  # tsc --noEmit
npm run build      # tsc (compile src/ → dist/)
npm run lint       # eslint .
npm run format     # prettier --write .
node dist/app.js   # run the compiled bot
```

## CI pipeline (local & GitHub Actions)

- **Pre-commit** (Husky + lint-staged): auto-formats and lints staged `.ts` files
- **GitHub Actions** (`.github/workflows/ci.yml`): on pushes to `main`, `master`, or `v3` and PRs targeting those branches, runs typecheck, lint, formatting, coverage, randomized tests, migration-tool checks, and Docker build.

## Project type

- **TypeScript, ESM** (`"type": "module"` in package.json). Use `import`/`export` syntax everywhere.
- Module resolution: `nodenext`. Use `.js` extensions in TS import paths.
- Source: `src/` → Output: `dist/`.

## Stack

| Layer                  | Library                                                    |
| ---------------------- | ---------------------------------------------------------- |
| Telegram bot framework | `grammy` v1                                                |
| AI / LLM               | `ai` (Vercel AI SDK v6) with DeepSeek via `@ai-sdk/openai` |
| Web search             | `@tavily/ai-sdk`                                           |
| Database               | `better-sqlite3` (unified SQLite)                          |

## Architecture

- `src/app.ts` — bot entrypoint (imports `dotenv/config`, creates Bot, registers handlers, creates ProactiveCallbacks, starts proactive checker)
- `src/configs/env.ts` — typed config reader from `process.env`
- `src/handlers/index.ts` — message handler: group filter, user lookup, trigger detection, command routing, runtime ingestion, sendAiMessages
- `src/libs/group-runtime.ts` — single-group runtime: message-level dedup, abuse gates, debounce, running/dirty lock, quiet mode, SQLite event/turn persistence, compaction trigger
- `src/libs/ai.ts` — DeepSeek Flash providers (explicit no-think + advisor high-thinking) with native image input and Gemini 3.5 Flash-Lite reply fallback, `classifyMessage()`, `generateAiTurn()` with stable tool-call architecture, `probeGate()` for proactive, one-shot `startSubagent`, compaction generation, on-demand rich-content tools
- `src/libs/system-prompt.ts` — `buildSystemPrompt()` (static persona + rules), `buildSessionContextBlock()` (summary/history/user data), `buildProbeSystemPrompt()` (lean probe variant), `buildLateBindingPrompt()` (current time + per-turn dynamic state)
- `src/libs/conversation-buffer.ts` — in-memory hot ring buffer: `pushMessage()`, `getHistory()`, `formatHistoryAsContext()`
- `src/libs/format-telegram.ts` — Markdown→Telegram HTML converter (bold, italic, code, links, LaTeX→Unicode)
- `src/libs/stickers.ts` — sticker facade: emoji-based lookup only (`getStickerFileId`), random fallback (`pickRandomStickerEmoji`), emoji-by-file-id reverse lookup (`getStickerEmojiByFileId`)
- `src/libs/telegram-image.ts` — Telegram file download as data URL (no sticker download/conversion)
- `src/libs/voice.ts` — optional AivisSpeech/Kohaku Japanese TTS, bounded WAV→Ogg/Opus, shared cooldown, cancellation and delivery-only transcript tracking; `compose.voice.yaml` adds the private engine
- `src/libs/video.ts` — stable video reader backend: native Gemini YouTube understanding and read-only Bilibili MCP transcript/metadata access
- `src/libs/proactive.ts` — two-stage proactive checker: `probeGate()` (cheap model), `generateAiTurn()` (full model), `ProactiveCallbacks` interface
- `src/libs/diary.ts` — diary system: rollover timer, Gemini Pro generation, Telegram/GitHub publishing, Pages polling, and Gemini 3.5 Flash-Lite group notice
- `src/libs/database-backup.ts` — daily online SQLite snapshot, encryption, local retention, and Telegram admin delivery
- `src/libs/time.ts` — dayjs timezone utilities: `now()`, `todayDateStr()`, `yesterdayDateStr()`, `formatTimestamp()`, `formatSystemPromptTime()`, configurable `APP_TIMEZONE`
- `src/libs/index.ts` — re-exports from `ai.ts`
- `src/services/database.ts` — unified SQLite connection, schema initialization, and migrations
- `src/services/persistence.ts` — SQLite operations for users, diary observations/generation records, runtime events/turns/state, and compactions
- `src/services/knowledge.ts` — robot autobiographical experiences and scoped concepts (SQLite v8), verified direct-message evidence, reset generations, hybrid retrieval and bounded current-state hints
- `src/services/experience-schema.ts`, `experience-storage.ts` — normalized experience/state, append-only milestones and source snapshots; `knowledge_records` remains a transactional retrieval/admin projection, not a separate memory type
- `src/services/knowledge-migration.ts`, `src/scripts/migrate-knowledge.ts` — explicit hash/version-checked redistribution of quarantined v7 events; defaults to a private snapshot rehearsal, never approves legacy settings
- `src/services/knowledge-index.ts` — version-checked event/concept embeddings, sharing the existing embedding worker without indexing raw chats or diary material
- `src/services/github.ts` — Git Data API publishing: `pushDiaryToGithub()` batches Hexo Markdown and optional wordcloud image into one commit; external repo automation may deploy Pages
- `src/global.d.ts` — shared `User`, `DiaryEntry`, `DiaryObservationV2`, and `DiaryGenerationRecord` types

## Secrets (important)

- All secrets live in `.env` (gitignored). Template at `.env.example`.
- `dotenv/config` is imported at the top of `src/app.ts`.
- `DATABASE_BACKUP_PASSPHRASE` is required and must be kept separately from encrypted backup archives.
- Firebase credentials are not used or mounted by production. `src/services/serviceAccountKey.json` is needed only by `tools/firestore-to-sqlite` during the one-shot maintenance migration before cutover.
- `GITHUB_TOKEN` and `GITHUB_REPO` are optional — bot runs fine without GitHub publishing.

## Conventions

- The bot is scoped to a **single Telegram group** (`tgGroupId` in config). Ignore other chats except supported admin DM commands.
- User nicknames and memories are stored in the unified SQLite database at `DATABASE_PATH` (default `data/nyarbot.sqlite`).
- The bot is meant to reply naturally, memorize users, understand images/stickers, and proactively join conversations — not just respond to commands.
- **Language**: The group chat is in Simplified Chinese. System prompt, classification prompt, and bot responses are in Chinese. Match the user's language if they switch.
- **DeepSeek API**: Base URL is `https://api.deepseek.com` (no `/v1` suffix). Thinking mode is **ON by default** — must explicitly send `thinking: { type: "disabled" }` for simple/fast responses.
- **Auto-retry**: `@grammyjs/auto-retry` is applied on `bot.api.config` before stream middleware to handle 429 rate limits.
- **Tool-call architecture**: Normal replies require `send_message`; raw text output is invisible inner monologue. Optional `send_voice` registers supplementary Japanese speech, never replacing normal text. Only a current explicit repeat-after-me request may produce voice alone. Morning/night greetings default to a short voice supplement, subject to cooldown. The `dismiss` tool is a binary speak/silence choice.
- **Dismiss retry**: When triggered (@/reply) but model chooses dismiss, simple/complex retry once; tech does not retry. Falls back to raw text or sticker.
- **Proactive two-stage probe**: Cheap model first, full model only if probe activates.
- **Single-group runtime**: Passive and proactive AI turns must go through `groupRuntime` so debounce, `running`, `dirty`, and quiet mode stay coherent.
- **KV cache strategy**: Keep `buildSystemPrompt()` byte-stable. Current time, hot-chat state, naturalness feedback, search/media availability, and mandatory search hints belong in late-binding user-context tail.
- **Stable tool schema**: `generateAiTurn()` keeps the main tool set stable (`send_message`, `dismiss`, memory tools, diary, sticker, rich-content tools, `webSearch`, `startSubagent`). Tools return a runtime-disabled reason internally instead of disappearing from the schema.
- **Compaction vs diary**: Compaction remains untrusted working memory in SQLite runtime tables. Structured observations and generated diaries are separate SQLite records. Do not mix them.
- **`formatForTelegramHtml`**: AI text and Markdown-enabled reply paths are converted to Telegram HTML; deterministic command replies/captions may bypass it.
- **`exactOptionalPropertyTypes: true`** in tsconfig — can't pass `undefined` for optional props; use conditional spread or separate assignment instead.
- **`webSearch` tool**: Keep schema stable. When flood protection disables search, expose a disabled tool that returns the reason; do not set the tool to `undefined`.
- **`zod/v4`**: Import Zod from `zod/v4` (new mini API), not plain `zod`.
- **Diary system**: Model writes structured observations via `writeDiary`. After 00:02, startup and interval checks scan the previous three dates; missing structured material falls back to legacy entries and then a bounded sample of persisted runtime events. Gemini 4 Hydrogen writes the diary through Cloudflare AI Gateway and Gemini 3.5 Flash-Lite writes its group notice; both model operations and the group notice delivery use bounded retries. SQLite records delivery by destination so checks can resume incomplete publication using the existing diary. Shutdown aborts active diary model, retry, Telegram, wordcloud, and GitHub operations before the database closes. Admin `/diary` is preview-only; `/diaryretry` can generate or resume publication for yesterday or earlier.
- **Timezone**: Date formatting is centralized in `src/libs/time.ts` and uses `APP_TIMEZONE` (default `Asia/Shanghai`). Use `todayDateStr()`, `formatTimestamp()`, etc. — never manual Date offset math.
- **Memory boundaries**: Approved `bot_rules` are authorized setting supplements/overrides, never inferred from experiences. Experiences belong to `bot` and preserve identity/experience continuity, not ordinary diary observations or user near-term facts. Same experience updates one record; lifecycle and validity are separate. No age/count eviction of accepted experiences or milestones; the 8-entry/1200-character prompt hint is not a storage limit. `recallMemory` targets bot/user/concept/mixed and prioritizes bot experiences for bot-history questions even if the hint is empty. `/reset` preserves durable stores while invalidating pending writes. Keep user-memory budgets unchanged; semantic indexes cover structured knowledge only. Legacy settings remain review-only and diary archives do not trigger publication. Proactive full turns share runtime context, but only current candidates may trigger speech.
