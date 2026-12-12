# Commands & Interactions

## Slash Commands

| Command                       | Who        | Description                                                              |
| ----------------------------- | ---------- | ------------------------------------------------------------------------ |
| `/help`                       | Anyone     | Show help text                                                           |
| `/love`                       | Anyone     | Get affection scoring breakdown + tsundere response                      |
| `/shock`                      | Anyone     | Zap the bot and trigger a shocked / frazzled reaction                    |
| `/stroke`                     | Anyone     | Pet the bot; normal intensity is affectionate, excess may draw protest   |
| `/roll [NdM]`                 | Anyone     | Roll dice immediately, then queue a short AI reaction                    |
| `/nighty`                     | Anyone     | Say goodnight; bot sends a morning greeting 8+ hours later               |
| `/status`                     | Admin only | Show uptime, buffer size, memory user count                              |
| `/reset`                      | Admin only | Clear buffer/summary; preserve user memories, rules, events and concepts |
| `/diary`                      | Admin only | Generate today's diary preview (private chat only)                       |
| `/wordcloud [date]`           | Admin only | Generate a wordcloud preview for a specific date (private chat only)     |
| `/diaryobs [date]`            | Admin only | List structured diary observations (private chat only)                   |
| `/diaryshow <id>`             | Admin only | Show one structured diary observation (private chat only)                |
| `/diaryedit <id> <json>`      | Admin only | Patch an observation with JSON (private chat only)                       |
| `/diaryretract <id> [reason]` | Admin only | Retract an observation (private chat only)                               |
| `/diaryregen [date]`          | Admin only | Regenerate a preview without saving or publishing (private chat)         |
| `/diaryretry [YYYY-MM-DD]`    | Admin only | Generate or resume diary publication (private chat)                      |

`/diaryretry` defaults to yesterday and accepts only yesterday or earlier. It reuses an existing diary and resumes incomplete channel, GitHub, or group notification steps.

For a historical diary with unknown delivery status, verify it is missing before running `/diaryretry YYYY-MM-DD channel` or `/diaryretry YYYY-MM-DD github`. A targeted retry only publishes to the selected destination. Group notices include a link only if Pages is confirmed ready at the time of delivery.

Admin-only commands check `TG_ADMIN_UID` against the sender's user ID.

## Natural Language Triggers

### @mention or Reply

When a user @mentions the bot or replies to one of its messages, the full AI pipeline is triggered:

1. **Classification** — `classifyMessage()` categorizes the message as `simple`, `complex`, or `tech`, and whether web search is needed.
2. **Model selection** — Every main chat tier uses non-thinking `deepseek-flash`; the main model invokes the high-thinking `startSubagent` advisor when deeper research is needed.
3. **Tool-augmented generation** — `generateAiTurn()` runs with tools (send_message, dismiss, memory, nickname, sticker, optional web search).
4. **Dismiss retry** — If the model chooses `dismiss` despite being triggered, simple/complex turns retry once; tech turns do not retry. The handler then tries to rescue a raw draft into real `send_message` output before falling back to a sticker.
5. **Output** — Messages formatted via `formatForTelegramHtml()` (Markdown→Telegram HTML), sent with typing indicator and optional sticker dispatch.

Before classification, the handler runs a lightweight local route so short chats, technical questions, detailed requests, and current-fact queries can be fast-pathed without always invoking `classifyMessage()`.

### Special Context Records

- Some bot outputs that do **not** originate from `send_message` are still written into the conversation buffer, such as `/love`, `/shock`, `/stroke`, `/roll`, `/reset`, standalone morning greetings, and daily diary notifications.
- In XML history, these entries carry a `kind="..."` attribute so the model can treat them as real prior events rather than ordinary user chat lines.

### Images & Media

- The handler retains raw Telegram references (`file_id` / `thumbnail_file_id`) for current-turn and reply-to media; the AI turn downloads images when needed.
- Full current-turn images and text are placed in one `deepseek-flash` user message instead of being pre-described by Gemini.
- Other media thumbnails remain available through `describeTelegramMedia`; proactive URL fetching stays disabled and older media remains context-only.
- Telegram image downloads accept only DeepSeek-supported JPEG, PNG, GIF, and WebP, preferring the actual byte signature over response metadata.

### URLs

- URLs are extracted from Telegram entities + regex fallback.
- No eager fetch is performed in handlers.
- During **passive replies**, the model can call `fetchUrlContent` or `readVideo` on demand.
- `readVideo` sends supported YouTube URLs directly to native Gemini for audio/visual understanding. Bilibili uses a read-only MCP path for subtitles and metadata; when subtitles are unavailable it returns metadata only.
- `fetchUrlContent` uses a three-tier strategy:
  1. **Twitter/X status links** → FxEmbed API v2 (`/2/status/{id}`)
  2. **Other links** → direct `fetch()` + HTML title/meta description extraction
  3. **Fallback** → Tavily Extract summarization
- URL content cache is in-memory (session-scoped), not persisted to SQLite.
- When fetching is permitted, Twitter/X content is verified first. An initial failure receives up to three retries (four attempts total, with short exponential backoff), stopping immediately on success. Exhausted triggered turns send an explicit fetch-failure message instead of silently dismissing or inventing content. Search/URL protection is not bypassed: blocked turns make no request and report the reason. Untriggered proactive turns remain silent.

### Stickers

Incoming sticker emoji remains the lightweight default context and sticker descriptions are not persisted. On a triggered turn, the bot may safely inspect a sticker thumbnail; it never passes an animated WebM sticker payload to the vision model, and unsupported payloads are skipped.

When answering, the LLM can respond with:

- **Text + sticker**: Calls `send_message` then `sendSticker` — sticker is dispatched after text messages.
- **Sticker only**: Calls only `sendSticker` without `send_message` — sticker is sent with a reply reference.
- **No sticker**: Calls only `send_message` — plain text reply.

The `sendSticker` tool exposes the hardcoded emoji list. The LLM selects by providing an emoji. Invalid emoji cancels sticker sending.

### Wordcloud Preview and Counting Rules

- `/wordcloud [date]` is available only in admin DMs; without an explicit date it previews today.
- Preview captions adapt to the requested date and say “today”, “yesterday”, or the explicit date instead of hard-coding “yesterday”.
- Forwarded messages still count toward the activity leaderboard and `messageCount`, but their forwarded text is excluded from the wordcloud body.

### Dice Rolls

- `/roll` defaults to `1d20`; `/roll 2d6` rolls two six-sided dice.
- Valid ranges are 1–20 dice and 2–99999 sides.
- The program sends the result or validation error immediately, then schedules a forced short AI follow-up through the single-group runtime.

### Videos, GIFs, Video Messages, Documents, and Audio

- The context preserves `file_id` and `thumbnail_file_id` references for these media types.
- The model can decide whether to call `describeTelegramMedia` and which file id to inspect.
- No eager thumbnail download/description is done in the message handler.

### Goodnight / Good Morning

- **Goodnight**: `/nighty` command only → immediately acknowledges with Telegram `first_name`, then persists `nightyTimestamp` in the background without waiting for user lookup, media extraction, or a model call.
- **Good morning**: If a user with a `nightyTimestamp` ≥8 hours old sends a message:
  - If they also @mention/reply to the bot → a system hint is injected so the reply naturally opens with a wake-up greeting.
  - If not → a standalone morning greeting is generated and sent.

### Love Confession

Text matching `LOVE_REGEX` (我爱你, 喜欢你, 嫁给我, love, etc.) triggers `generateLoveResponse()` — a dedicated prompt that scores affection based on the user's memories (freeform scoring criteria, memory-based items, total score) and delivers a persona-consistent tsundere response.

## LLM Tools

The `generateAiTurn()` function exposes these tools to the model:

| Tool                    | Description                                                                            |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `send_message`          | Send a message to the group — the only way to speak; can be called multiple times      |
| `dismiss`               | Choose not to reply (binary speak/silence choice)                                      |
| `saveMemory`            | Record a memory about a group member (uid must be from the recent members list)        |
| `setNickname`           | Set/update a group member's preferred nickname                                         |
| `deleteMemory`          | Remove a specific memory about a group member                                          |
| `sendSticker`           | Select a sticker by emoji from the hardcoded pack; invalid emoji cancels sending       |
| `describeTelegramMedia` | On-demand media description; proactive access is limited to candidate images           |
| `fetchUrlContent`       | On-demand URL extraction/summarization for links in current turn (passive only)        |
| `readVideo`             | Read YouTube audio/visual content or Bilibili subtitles with metadata-only fallback    |
| `writeDiary`            | Create, update, supersede, or retract a structured diary observation                   |
| `webSearch`             | Tavily search; stable schema, returns a reason when runtime flood protection blocks it |
| `startSubagent`         | One-shot URL/media/technical research helper; cannot send group messages               |

If a web search already succeeded during prefetch before generation, that counts as the turn's required search; the model only needs to call `webSearch` again when the prefetched result is still insufficient.

User-memory/nickname tools validate the `uid` against `allowedUids` (the set of UIDs present in the recent conversation buffer) before writing to SQLite. Experiences and settings have separate source, ownership and authorization checks.

### 1.5.0 Memory and Link Boundaries

- Personal facts stay in the corresponding user's memory; bot experiences require bot-owned continuity, not ordinary interactions.
- `recallMemory target=bot/user/concept/mixed` separates retrieval domains. Bot-history questions prioritize bot experiences, including completed records absent from the current hint; user queries retain UID checks.
- Default-expression/persona changes use authorized `saveBotRule` patches with optional slots and supplement/override operations. Existing slots require explicit replacement. Experiences do not authorize settings.
- `/reset` clears working context, preserves durable stores and invalidates pending writes. Compatible `searchEvents/searchConcepts` names do not authorize generic user-event storage.
- Failed Twitter extraction still allows replies based on supplied text, quotes and actually visible images; missing tweet content must not be invented. Quotes are not new direct statements or write authorization.

See the [v8 guide (Chinese)](memory-v8.zh-CN.md).

### Tool Call Flow

```
User message → classifyMessage() → generateAiTurn()
                                        │
                                        ├─ Model calls send_message → text added to messages[]
                                        ├─ Model calls dismiss → dismissed = true
                                        ├─ Model calls saveMemory → SQLite write
                                        ├─ Model calls setNickname → SQLite write
                                        ├─ Model calls deleteMemory → SQLite delete
                                         ├─ Model calls sendSticker → file_id selected for dispatch
                                         ├─ Model calls describeTelegramMedia → on-demand media description
                                         ├─ Model calls fetchUrlContent → on-demand URL summary
                                         ├─ Model calls readVideo → YouTube/Bilibili video information
                                         ├─ Model calls writeDiary → structured observation mutation
                                         ├─ Model calls webSearch → Tavily search executed
                                         ├─ Model calls startSubagent → one-shot research summary
                                        │
                                        ▼
                                 AiTurnResult
                                  ├─ { action: "send", messages, stickerFileId }
                                  └─ { action: "dismiss", rawText? }
```

### Dismiss Retry (Triggered Path Only)

When the user explicitly @mentions or replies to the bot and the model chooses `dismiss`:

1. Retry simple/complex turns once with `[系统提示：用户明确@了你或回复了你，你必须回复，不要选择沉默。]`; tech turns do not retry.
2. If the turn still returns `dismiss`:
   - If `rawText` exists → try to rescue it into real `send_message` output; successful rescue sends those messages without a sticker.
   - If rescue fails → send the raw draft as one message + random sticker.
   - If `rawText` is empty → send only a random sticker (with reply reference).

Proactive messages are NOT retried — silence is a valid and expected outcome when the bot speaks unprompted.

## Message Formatting

AI text and other Markdown-enabled reply paths are processed through `formatForTelegramHtml()` before sending. Deterministic command replies and some captions are sent directly.

- **Code blocks**: ` ```code``` ` → `<pre><code>`
- **Inline code**: `` `code` `` → `<code>`
- **Bold**: `**text**` → `<b>text</b>`
- **Italic**: `*text*` → `<i>text</i>`
- **Strikethrough**: `~~text~~` → `<s>text</s>`
- **Links**: `[text](url)` → `<a href="url">text</a>`
- **LaTeX math**: `$...$` → `<code>` with Unicode conversion, `$$...$$` → `<pre><code>`
- Falls back to plain text if HTML parsing fails

## Typing Indicator

A `sendChatAction("typing")` is sent at the start of `handleAiTurn()` and after each dismiss retry, so users see "typing..." while the AI generates.

# Optional voice (1.2.0)

When enabled, normal replies retain text and may attach short Japanese speech. A current explicit repeat-after-me request can be translated to Japanese and sent as voice alone. `/nighty` and existing wake-up greetings default to a voice supplement, subject to shared cooldown; no new scheduled greetings or proactive triggers are added. See the [voice guide](voice.zh-CN.md).
