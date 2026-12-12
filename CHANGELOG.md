# Changelog

## [Unreleased]

## [1.5.1] — 2026-12-12

### Changed

- Reorganize administration into memory/content, internal data and operations. Give bot experiences, group concepts, authorized settings and legacy migration archives dedicated pages; keep `/knowledge` as a compatibility route.
- Show experience lifecycle and validity independently, with server-side filters, readable structured details and read-only links to milestones, evidence and retrieval projections. Completed experiences are not treated as invalid.
- Group raw database tables by their v8 role, preserve validated business edits and provide matching desktop tables, mobile cards and a scrollable sidebar.

### Fixed

- Select `knowledge_records` explicitly for experience/concept business pages instead of accidentally selecting the alphabetically first internal experience table and displaying empty titles.
- Display authorized settings' real creation timestamp and support server-side sorting and status filtering; do not request the nonexistent `updated_at` field.

### Upgrade and verification

- Align bot and admin package versions at 1.5.1. SQLite remains v8; an already migrated installation must not repeat v7 redistribution. Deploy both bot and admin because filtering also changes the server.
- Desktop/mobile category regressions cover the internal-table selection bug and setting timestamps/sorting. Existing large frontend bundle warnings and outstanding real-login/model/voice acceptance are not resolved by this release.
- Follow the [1.5.1 deployment runbook](docs/release-1.5.1.zh-CN.md); final CI, image scans and production health are recorded with the release commit/PR, not inferred from this entry.

## [1.5.0] — 2026-12-12 (main deployment)

### Added

- SQLite v8 autobiographical experiences with bot-only ownership, continuity reasons, separate lifecycle/validity, append-only milestones and per-stage evidence snapshots. Completed experiences remain historical memory; routine observations and user near-term facts are not bot experiences.
- Authorized setting slots with `override` / `supplement` operations in `bot_rules`. Conflicting active slots require explicit replacement; historical setting requests never become approved rules through migration.
- Unified `recallMemory` targets (`bot`, `user`, `concept`, `mixed`), with bot-history priority even when the current-state hint is empty, while retaining user-scope checks and compatible knowledge tools.
- Hash/version/source-checked v7 redistribution tooling: private-snapshot rehearsal by default, explicit apply with a new backup, transactional classification, merge provenance and an immutable legacy audit archive.

### Changed

- Separate persistent retention from the current-state hint (up to 8 entries / 1200 characters). Accepted experiences and milestones no longer use the old 20-active / 180-day eviction policy; storage guards reject writes instead of silently deleting history.
- Maintain structured experience/concept tables and the existing search/admin projection in the same transaction. Expose structured records, milestones, sources and legacy archives as read-only database views; business edits keep using validated knowledge operations.
- Rewrite the course's experience case study and update memory lifecycle, context, RAG, setting authorization, administration and web-evidence lessons. Keep existing URLs, the standalone beginner examples and the archived v1 course.

### Fixed

- Continue normal replies after Twitter extraction fails, using only the supplied message, quoted text and actually visible images; do not invent unread tweet content.
- Synchronize newly supplied start times into structured experience records.
- Set imported user-memory recording times before budget compaction while evaluating expiry against the current time; preserve existing duplicate timestamps and roll back rejected migrations without deleting newer memories.

### Upgrade and release gates

- **Database migration required: v7 → v8.** Startup schema migration archives old events; explicit redistribution is a separate step. Stop bot/admin writes, refresh private exports and backups, and validate the manifest before applying. Old v7 binaries cannot open v8; an image-only downgrade is not a rollback.
- User-memory budgets, diary publication semantics and offline CodeAct boundaries are unchanged. Rebuild bot/admin only; preserve shared services. See the [v8 migration guide](docs/memory-v8.zh-CN.md) and [1.5.0 release runbook](docs/release-1.5.0.zh-CN.md).
- Deployed from main commit `ca0b9e8e15053ea5d213619c9368318669f966b6` after PR #32, passing CI and production v8 redistribution/integrity checks. No 1.5.0 tag or GitHub Release was created and package versions still read 1.4.0 at that deployment. [Deployment evidence](https://github.com/yinyanfr/nyarbot/pull/32#issuecomment-7649506856); real-model/login/voice acceptance remains separate.

## [1.4.0] — 2026-12-12

### Added

- Responsive normal/simple display controls across data viewers, knowledge revisions, tasks, logs and audits. Mobile defaults to readable cards and icon-only controls; desktop defaults to tables.
- Simple cards retain detail/edit actions, ownership, status and relevant times. Diary publication cards show destination and delivery result.

### Changed

- Split administrator user and memory viewers; add exact nickname/UID filtering, visible memory ownership, and paginated personal memories in user details.
- Combine events and concepts in one business view with readable Chinese details, revision history and index status; retain the raw database browser and existing JSON editing/conflict semantics.
- Give every console action explicit configuration and execution labels, effect descriptions and readable structured results; opening or cancelling a dialog never submits a task.
- Separate spontaneous voice cooldown (10 minutes) from administrator previews (15 seconds), keeping synthesis concurrency at one. Explicit voice requests, `/nighty` and fixed wake-up greetings bypass and do not consume either cooldown.

### Fixed

- Clear source pagination, search, sorting and selection when following database relations.
- Restore server-side sorting for real business columns and show memory records newest first by default; do not offer SQL sorting for JSON-derived fields.
- Preserve the current page when switching between table and card views, including client-paginated logs, jobs and audits.
- Recognize current explicit reading/continuation requests, clarify missing content and report voice delivery failures without losing delivered text. Quoted or negated requests do not authorize voice-only replies; successful voice-only delivery does not trigger a fallback sticker.
- Bind two-step administrator rule confirmation to the actual Telegram reply chain and original correction. Reuse an existing active rule from the same source instead of duplicating it or saving a behavior rule as user memory.

### Docs and release gates

- Extend administrator, voice and rule-confirmation guides and the engineering course with responsive-state, delivery and source-verification exercises.
- npm audits of the bot, administrator website, course and migration tool report no known vulnerabilities, including development dependencies. This is not an image scan or a guarantee against unknown vulnerabilities.
- SQLite remains v7; rebuild only the bot and administrator website. Preserve voice Engine, offline worker/broker, shared Telegram API and Ollama. CI, image scans, deployment evidence and outstanding real-login/voice acceptance belong in the PR/Release. See the [1.4.0 runbook](docs/release-1.4.0.zh-CN.md).

## [1.3.0] — 2026-12-11

### Added

- Optional React management website with legacy Telegram Login Widget, an ordinary-user placeholder, and an administrator-only dashboard, database browser, business-data editor, console, task details and audit trail. Uses Ant Design and CSS Modules, not Tailwind.
- Authenticated private Unix-socket RPC in the existing bot process: no second Telegram poller, Bot Token, production-database mount, Docker socket, arbitrary SQL or shell in the website.
- Serialized console tasks for proactive pause/resume, diary preview/retry, wordcloud preview, encrypted backup, four-style Kohaku previews, knowledge-index batches, context reset and diagnostics.
- Dedicated Compose overlay, loopback-only `20911` port, existing-certificate Nginx template, deployment/rollback runbook and a course chapter on authorization and safe administration.

### Security

- Validate Telegram HMAC, freshness, one-time login challenges and replay protection. Require secure sessions, administrator authorization at both boundaries, Origin and CSRF checks for mutations.
- Restrict writes to business operations with revision/conflict checks and existing retraction semantics. Published diaries cannot be deleted; edits never republish automatically. Internal/index/publication tables remain read-only.
- Separate website sessions and audit SQLite files from bot schema v7. Expose bounded redacted log summaries and controlled failure reasons, not exception payloads or stacks. Website image build tools remain in the build stage.

### Fixed

- Preserve SQLite numeric/NULL types when browsing so memory records remain editable; truncate text only.
- Reset and control console task dates to prevent submitting a hidden date from an earlier dialog.
- Record task failures with a task ID; return safe actionable reasons while keeping unknown exception details out of the web UI.
- Resume proactive scheduling immediately after a pause/resume cycle.
- Include Node 26's required `libatomic1` runtime library in the website image and execute Node/native SQLite as the non-root runtime user during the build, so a build cannot pass with an unstartable runtime.

### Compatibility and release gates

- SQLite remains v7. Rebuild only the bot and new website; keep the existing hardened voice Engine, offline CodeAct worker/broker, shared Telegram Bot API and Ollama unchanged.
- Existing encrypted bot backups do not include website sessions or audit files; back those up separately. Rollback must preserve post-upgrade business data.
- CI, image-build/security evidence and production checks are recorded in the PR/Release, not assumed here. Real Telegram Widget login requires BotFather `/setdomain` and manual acceptance. See [the 1.3.0 runbook](docs/release-1.3.0.zh-CN.md).

## [1.2.2] — 2026-12-11

### Security

- Replace the held upstream AivisSpeech CPU 1.2.0 image with a locally built derivative of digest-pinned CPU 1.3.1. Apply available Ubuntu updates, remove compiler/development headers and build caches, and uninstall the global build-only pip/uv toolchain.
- Explicitly override upstream Style-Bert-VITS2's `nltk<=3.8.1` constraint with SHA-256-verified NLTK 3.10.4 and its defusedxml dependency. This derivative is supported only for this bot's Japanese synthesis path, not general English frontend compatibility; upstream dependency metadata is not rewritten and `uv sync` must not run at startup.
- Upstream 1.3.1 alone still reports 50 Critical / 785 High, including kernel-source findings associated with development headers and old NLTK. Final derivative scan and four-style synthesis acceptance belong in the release PR; do not assume a smaller scan establishes zero risk.

## [1.2.1] — 2026-12-11

### Security

- Replace the bot's Debian 12 Node runtime image with a pinned Debian 13 runtime, apply available distribution updates and copy only the Node binary. Build native addons and the voice encoder on Debian 13 as well. Keep Node 24.19.0, non-root UID/GID 1000, application dependencies and offline CodeAct isolation unchanged.
- Do not ship the build-time npm/npx/Yarn toolchain in the runtime. The held 1.2.0 bot image reported 5 Critical / 65 High: three Critical in old `perl-base`, one source-package MiniZip finding against `zlib1g`, and one Critical plus 31 High in bundled npm dependencies. Do not suppress findings or remove required application packages to hide them.
- 1.2.0 was merged but its Release and production switch were held. New candidate scans, CI and deployment evidence will be recorded in the follow-up PR/Release; copied Node and source-built FFmpeg still have scanner coverage limitations. No zero-vulnerability claim is implied.

## [1.2.0] — 2026-12-10

### Added

- Optional Japanese Telegram voice messages through self-hosted AivisSpeech Engine and Kohaku's four styles. Normal replies keep their text; explicit repeat-after-me requests can use voice alone after translation to Japanese. Morning/night greetings attach short voice notes, including `/nighty` and wake-up greetings, subject to cooldown.
- Bounded synthesis, PCM-WAV to Ogg/Opus encoding, cancellation, proactive stale-result checks and delivery-only transcript tracking. Add a pinned private Docker overlay and checksum-verified model installer; disabled by default without configuration.

### Changed

- Upgrade both the dedicated voice encoder and offline CodeAct FFmpeg/ffprobe to signature-verified, SHA-256-pinned FFmpeg 9.1. Keep CodeAct networking/devices/autodetection disabled; the voice encoder only accepts piped PCM WAV and produces Ogg/Opus.
- SQLite remains v7. Deploy the rebuilt bot and worker with the matching broker; append the voice overlay only after model installation, Engine readiness and release security checks. Shared Telegram API and Ollama services need no restart.

### Fixed

- Voice-only authorization requires a current explicit repeat request, not quoted, negated or explanatory text. Known wake-up greetings receive a default voice intent even without a literal morning keyword in the generated text.

### Docs

- Add Japanese voice setup, license attribution, bounded delivery/failure behavior, release and rollback procedures, and a course chapter on separating model intent from external delivery.
- Media-stage tests passed locally on arm64; this is not full production-image security or Telegram playback acceptance. Record final CI, scans and deployment results in the Release and PR rather than assuming earlier 1.1.1 risk acceptance covers new images.

## [1.1.1] — 2026-12-10

### Security

- **Offline media dependency reduction**: build FFmpeg/ffprobe 7.1.6 from a SHA-256-pinned upstream archive whose PGP signature was verified. Disable networking, devices and external-library autodetection; retain local-file processing, H.264 via libx264, Opus via libopus and zlib. No desktop, streaming/TLS or system XML dependency chain is installed.
- **Remove three Critical findings**: omit Debian libxml2, libmbedcrypto16 and librist4 instead of suppressing their findings. The amd64 candidate scan reports 0 Critical, 78 High, 124 Medium, 101 Low and 20 Unknown; remaining High findings have no listed fixed version. Trivy does not independently inventory the copied Node binary or source-built FFmpeg, so these counts are not a full vulnerability guarantee.
- **Acceptance**: non-destructive real-gVisor checks pass for attachment transfer, EPUB, H.264/Opus encode/probe, absent vulnerable system dependencies, disabled network protocols, read-only root and missing credentials/installers. Tests can select an immutable candidate with `CODEACT_TEST_IMAGE` without retagging production. Shared-host PID/OOM pressure tests were not run.
- **Release status**: 1.1.0 was tagged and merged, but production deployment and its draft Release were held after the scan. This follow-up does not move that tag. The operator accepted the documented residual risk and authorized 1.1.1 deployment after CI; the final result is recorded in its Release and PR #23.

## [1.1.0] — 2026-12-10

### Release highlights

- **On-demand Telegram attachments in offline CodeAct**: `fetchTelegramFile(ref)` imports only authorized attachments when requested by the model, then returns a random `/work` path for parsing. Passive turns can use current/replied attachments and the latest 20 hot-buffer messages; proactive turns can use only current probe candidates. Textual file IDs and arbitrary URLs grant no access.
- **Bounded file handling**: maximum 20 MiB per file, three attempts and 40 MiB total per turn; successful repeated references reuse the imported path. The bot and broker enforce independent limits. Tokens, download URLs and host cache paths never enter the worker.
- **Preinstalled file tools**: PDF, Office, EPUB, HTML/XML and image libraries, plus file/jq/unzip/7-Zip/FFmpeg. `safe-extract` bounds ZIP/TAR extraction and rejects dangerous entries; `read-epub` preserves reading order and emits complete JSON within 23,000 UTF-8 bytes. No OCR, speech transcription, generated-file export or runtime dependency installation.
- **Compatibility and deployment**: SQLite stays at v7. Upgrade the bot, host broker and worker image together; rebuild the worker rather than reusing an old image. gVisor remains mandatory, workers remain offline, and shared services need no restart. Existing v7 backups and rollback procedures remain applicable.
- **Regression fixes**: accept ordinary TAR `.`/`./` directory markers without accepting same-named files; bound EPUB output by serialized bytes to avoid broken JSON after broker truncation.

### Earlier changes included in 1.1.0

- **Long-term memory recall**: look up clearly requested memories before replying, and nudge the bot to check past preferences and agreements when recent context is insufficient. SQLite schema v4 adds optional self-hosted semantic search with shadow mode and keyword fallback; retention and greeting behavior are unchanged.

### Maintenance — 2026-11-17

- **Diary model**: replace Gemini 3.1 Pro Preview with `gemini-4-hydrogen`, retaining the native Google AI Studio route through Cloudflare AI Gateway and updating persisted generation model metadata. Notification and reply-fallback models are unchanged.
- **Twitter/X fetch reliability**: verify status links before replying, retry failed reads up to three times after the initial attempt with short exponential backoff, and stop on success. Exhausted triggered turns now send an explicit failure message rather than silently dismissing. Search/URL flood protection remains enforced and blocked triggered turns report the reason without making requests; proactive turns remain silent.
- **Dependency security**: audit the application and isolated Firestore migration tool; refresh vulnerable migration-tool dependencies and pin patched glob/minimatch versions without changing the production dependency tree.

### Added

- **Ongoing events and scoped concepts (SQLite v7)**: track subjects, participants, progress, outcomes, definitions, aliases, and direct-message evidence separately from user memories and approved rules. Stable `searchEvents`, `searchConcepts`, and `rememberKnowledge` tools provide bounded retrieval and writes; compaction can propose up to six knowledge updates without an extra per-message extraction call. Structured knowledge uses an isolated hybrid index with keyword fallback.
- **Unified SQLite persistence and encrypted backups** (`src/services/database.ts`, `src/services/persistence.ts`, `src/libs/database-backup.ts`, `tools/firestore-to-sqlite`): production persistence now uses `data/nyarbot.sqlite`; a one-shot maintenance tool migrates Firestore and the legacy wordcloud database, and daily encrypted SQLite backups are sent to the Telegram admin.
- **Local AI routing and advisor hints** (`src/handlers/index.ts`, `src/libs/ai.ts`, `src/libs/system-prompt.ts`, `src/libs/proactive.ts`): short casual chats, technical/math prompts, detailed requests, and current-fact queries can now be fast-pathed locally before falling back to full classification.
- **`/stroke` command** (`src/handlers/index.ts`, docs): added a dedicated petting reaction flow parallel to `/shock`.
- **Fallback rescue send path** (`src/libs/ai.ts`, `src/handlers/index.ts`): dismissed raw drafts are now retried through a real `send_message` rescue flow before sticker-only fallback, so visible replies stay closer to the model's intended output.
- **Daily local wordcloud pipeline** (`src/services/local-wordcloud-store.ts`, `src/libs/wordcloud.ts`, `src/app.ts`, `src/handlers/index.ts`, `src/configs/env.ts`, `package.json`): the bot now stores recent human group messages in local SQLite, generates a colorful square wordcloud for yesterday after midnight, posts it to the group with top-5 active users, and supports admin DM preview via `/wordcloud [date]`.
- **`/roll` command** (`src/handlers/index.ts`, `src/libs/group-runtime.ts`): added `1d20` default and `NdM` notation with 1–20 dice / 2–99999 sides, immediate random results, validation errors, and a serialized AI reaction.
- **Same-day wordcloud slots and diary assets** (`src/libs/wordcloud.ts`, `src/libs/diary.ts`): while the bot is running, wordclouds attempt a noon slot before 18:00 and an evening slot after 18:00, retain reusable PNG artifacts, and provide the previous-day image to Telegram channel and blog diary publishing.
- **Diary observation subject identity** (`src/global.d.ts`, `src/services/firestore.ts`): structured observations can carry stable subject uid/name/username snapshots, with uid-aware deduplication.
- **Structured diary administration** (`src/handlers/index.ts`, `src/services/firestore.ts`): added `DiaryObservationV2` create/update/supersede/retract storage, generation records, and private admin `/diaryobs`, `/diaryshow`, `/diaryedit`, `/diaryretract`, and `/diaryregen` commands.

### Changed

- **Conversation continuity**: full proactive and passive turns share persisted summaries and recent events; the proactive probe still considers only current candidates. A bounded active-event directory supplies background, with details retrieved on demand. Events do not expire from silence, and `/reset` preserves events and concepts while invalidating pending writes. Migration does not backfill pre-migration storylines.
- **DeepSeek Flash 4.1 routing and vision** (`src/libs/ai.ts`, `src/libs/telegram-image.ts`): all DeepSeek calls now use `deepseek-flash`; normal calls explicitly disable the default high thinking mode, only `startSubagent` advisors enable high thinking, and Telegram images are sent with the main user text instead of being pre-described by Gemini.
- **Diary retries** (`src/libs/diary.ts`, `src/services/persistence.ts`): Gemini diary generation and notification copy retry errors and empty output with bounded backoff, while group notification delivery retries transient failures and records successful delivery in SQLite so an unsent notice can resume after restart. Shutdown aborts in-flight diary model, wordcloud, Telegram, and GitHub work before closing persistence.
- **Model-call timeouts** (`src/libs/ai.ts`, `src/libs/diary.ts`, `src/libs/telegram-image.ts`): main turns, subagents, vision calls, diary generation, and external fetches now have total timeout guards so one stuck request cannot pin typing/running state.
- **Search and routing heuristics** (`src/handlers/index.ts`, `src/libs/ai.ts`, `src/libs/system-prompt.ts`): successful prefetch now counts as a completed search, current-fact queries are detected more precisely, and search hints no longer over-trigger on casual `今天/现在` usage.
- **Persistent-tool gating** (`src/handlers/index.ts`, `src/libs/ai.ts`, `src/libs/system-prompt.ts`, `src/libs/proactive.ts`): lightweight proactive/casual turns can skip memory/diary writes, while normal triggered turns keep them available.
- **Simplified Chinese normalization** (`package.json`, `src/handlers/index.ts`): `opencc-js` now normalizes traditional input before local routing so keyword detection works consistently.
- **Reset/runtime summary behavior** (`src/handlers/index.ts`, `src/services/firestore.ts`): `/reset` now clears the active runtime summary injection path as well as the chat buffer.
- **Search prefetch policy** (`src/libs/ai.ts`, `src/libs/system-prompt.ts`): successful prefetch now counts as a completed search for the current turn, and mandatory search hints no longer conflict with the prefetch flow.
- **Memory and diary heuristics** (`src/libs/ai.ts`, `src/libs/system-prompt.ts`, `src/handlers/index.ts`): `saveMemory` now prefers reusable user facts, `writeDiary` is more candidate-first, and `memoryCandidateHints` are narrower to reduce false positives.
- **Wordcloud rendering and filtering** (`src/libs/wordcloud.ts`, `src/services/local-wordcloud-store.ts`, `src/handlers/index.ts`): the wordcloud now uses a bundled full Source Han Sans variable font for CJK text, records forwarded-message state, excludes forwarded text from the cloud body while still counting it in activity stats, removes messages edited into commands, deduplicates repeated tokens within a single message, and uses a tighter center-heavy layout with filler/negative token filtering.
- **Diary generation and notification models** (`src/libs/diary.ts`, `src/libs/ai.ts`): Gemini 3.1 Pro Preview now generates diaries; Gemini 3.5 Flash-Lite reads the complete diary and produces a restrained 1–2 sentence group introduction, while link readiness and challenge copy are appended deterministically.
- **Reply model failover** (`src/libs/ai.ts`): proactive and passive reply steps now switch from unavailable DeepSeek models to Gemini 3.5 Flash-Lite without replaying completed tool effects; fallback warnings are rate-limited and main-turn metrics record the responding model.
- **Proactive candidate handling** (`src/libs/proactive.ts`, `src/libs/group-runtime.ts`): only messages after the latest bot output are reply candidates, and activity revisions cancel stale probe/generation output before or between dispatches.
- **Fast `/nighty` handling** (`src/handlers/index.ts`): goodnight acknowledgements now bypass normal user/media processing and persist the timestamp in the background.
- **Batched GitHub diary publishing** (`src/services/github.ts`, `src/libs/diary.ts`): diary Markdown and optional wordcloud images are committed together through Git blobs/tree/commit and a non-force branch update.
- **Stroke response tone** (`src/libs/ai.ts`): normal petting reactions are more openly affectionate instead of being forced into frazzled tsundere behavior.

### Fixed

- **Compaction and event lifecycle guards**: reject negated/question completion evidence, revalidate protected-summary retirement sources inside the commit transaction, and cancel stale commits without changing the summary or cursor. Programmatically retain protected unresolved items and concept definitions, including oversized legacy entries, so new output limits do not trap old summaries in retry loops.
- **Proactive checker recovery** (`src/libs/proactive.ts`, `src/handlers/index.ts`): transient model/API failures now use bounded exponential backoff instead of permanently stopping the checker; successful silent checks reset the consecutive-failure count, and `/status` exposes checker health.
- **Diary gaps after quiet days or restarts** (`src/libs/diary.ts`, `src/services/firestore.ts`, `src/app.ts`): startup and interval checks now catch up missing diaries from the previous three dates, with persisted runtime events as bounded fallback material when no structured observation or legacy entry is available.
- **Retry-side diary duplication** (`src/libs/ai.ts`, `src/handlers/index.ts`, `src/services/firestore.ts`): retry turns no longer duplicate persistent diary writes or other side effects.
- **Image-trigger reply policy** (`src/libs/ai.ts`, `src/libs/system-prompt.ts`, `src/libs/proactive.ts`): when a message needs image understanding, the bot now requires it before speaking, instead of bluffing around the image.
- **Turn metrics consistency** (`src/handlers/index.ts`): rescue-generated `send_message` calls are now reflected in turn tool-call records and logs.
- **Wordcloud startup catch-up and preview wording** (`src/libs/wordcloud.ts`, `src/services/local-wordcloud-store.ts`): restarts after midnight no longer skip yesterday's wordcloud, and preview captions now use the requested date instead of hard-coded “yesterday”.
- **Telegram image MIME detection** (`src/libs/telegram-image.ts`): known image byte signatures take precedence; an `image/*` response header is accepted as fallback, and payloads with neither are rejected.
- **Animated sticker vision prefetch** (`src/handlers/extract-content.ts`, `src/libs/ai.ts`): sticker thumbnails are retained for safe inspection without passing animated/non-image sticker payloads to vision.
- **Diary asset URLs** (`src/services/github.ts`): generated Markdown now uses root-relative `/img/diary/...` paths.
- **Proactive dispatch accounting** (`src/libs/proactive.ts`): only successfully dispatched Telegram text/stickers are recorded, while failed sends mark the turn as errored.

### Docs

- **Event/concept memory guide and course**: document storage boundaries, budgets, source/version/reset validation, SQLite v7 backup and rollback, and the distinction between continuity and permanent persona changes. Real-model replay requires separate acceptance.
- **README/docs sync** (`README.md`, `README.en.md`, `docs/architecture.md`, `docs/architecture.zh-CN.md`, `docs/configuration.md`, `docs/configuration.zh-CN.md`, `docs/commands-and-interactions.md`, `docs/commands-and-interactions.zh-CN.md`): documented the local wordcloud pipeline, preview command, local SQLite/envs, forwarded-message policy, bundled CJK font rendering, and layout/filtering behavior.

## [1.0.0] — 2026-05-21

### Added

- **Telegram channel diary publishing** (`src/libs/diary.ts`, `src/app.ts`, `src/configs/env.ts`, `.env.example`): midnight-generated diaries can now be pushed as full-text posts to a Telegram channel via `TG_DIARY_CHANNEL_ID`.
- **Prompt-safety layer** (`src/libs/prompt-safety.ts`): introduced centralized normalization, suspicious-pattern filtering, and untrusted-data helpers for prompt assembly, memory storage, and diary notes.

### Changed

- **`/shock` expanded and hardened** (`src/handlers/index.ts`, `src/libs/ai.ts`): command now supports intensity and optional extra text, with injection-resistant handling of user-supplied text.
- **Prompt trust-boundary refactor** (`src/libs/system-prompt.ts`, `src/libs/ai.ts`, `src/libs/proactive.ts`): recent history, memories, nicknames, and other user-controlled content are no longer treated like trusted system instructions. They are passed as explicit untrusted context blocks instead.
- **Diary publishing diagnostics** (`src/libs/diary.ts`, `src/app.ts`): channel publish attempts, HTML fallback, success, skip reasons, and failures now emit clearer logs. Final failures are raised as `error` so admin DM notification is triggered.

### Fixed

- **Edited-message `/shock` handling** (`src/handlers/index.ts`): removed an early return that could suppress `/shock` command handling in edited-message flows.
- **Prompt injection exposure** (`src/libs/ai.ts`, `src/libs/system-prompt.ts`, `src/libs/diary.ts`, `src/services/firestore.ts`): tightened direct and second-order injection paths involving shock text, memories, nicknames, external summaries, and diary observations.
- **Memory deletion correctness** (`src/services/firestore.ts`, `src/libs/ai.ts`): deletion now normalizes input the same way storage does, checks whether an entry was truly removed, and avoids false-success responses.

### Docs

- **Release docs polish** (`README.md`, `README.en.md`, `CHANGELOG.md`): added bilingual README cross-links, badges, a cleaner project overview, and release-ready 1.0 presentation.

## [0.8.3] — 2026-05-17

### Changed

- **On-demand rich content tools** (`src/handlers/extract-content.ts`, `src/handlers/index.ts`, `src/libs/ai.ts`, `src/libs/proactive.ts`, `src/libs/system-prompt.ts`): media and link preprocessing was removed from handlers. The bot now keeps raw `file_id` / `thumbnail_file_id` / URL references in context and lets the LLM call `describeTelegramMedia` / `fetchUrlContent` only when needed. Proactive replies cannot use these tools.
- **Session-only rich content cache** (`src/libs/ai.ts`): media descriptions and URL summaries are cached in-process for the current session only, instead of being written to Firestore.
- **Twitter/X integration upgraded to FxEmbed v2** (`src/libs/ai.ts`): tweet fetching now uses `https://api.fxtwitter.com/2/status/{id}` and the new v2 response shape.
- **Conversation buffer URL markers restored** (`src/handlers/index.ts`): lightweight `[链接: ...]` markers are preserved in the in-memory history so passive/proactive context still retains link presence even without eager fetches.
- **Special bot context records** (`src/libs/conversation-buffer.ts`, `src/handlers/reply-and-track.ts`, `src/handlers/index.ts`, `src/libs/diary.ts`, `src/app.ts`): command replies and other non-`send_message` bot outputs can now be written to history with explicit `kind` markers (e.g. love/shock/reset/morning_greeting/diary_notification), so the LLM can reliably treat them as real prior events.
- **Prompt behavior tuning** (`src/libs/system-prompt.ts`): removed the explicit suggestion to overuse “草”, and adjusted group-chat rules so adult-topic banter between adults is handled naturally instead of being mechanically refused by the base model.

### Added

- **`/shock` command** (`src/handlers/index.ts`, `src/libs/ai.ts`, `README.md`, docs): lets users “electrocute” the bot when it hallucinates or says something annoying. The LLM generates a short, visibly shocked /炸毛-style reply.

### Removed

- **Firestore image cache path** (`src/services/firestore.ts`, `src/app.ts`): removed image cache CRUD, startup cleanup, and `/status` image-cache reporting because rich content is no longer persisted there.

### Docs

- **Prompt/context schema and interaction docs** (`docs/prompt-xml-schema.md`, `docs/architecture.md`, `docs/architecture.zh-CN.md`, `docs/commands-and-interactions.md`, `docs/commands-and-interactions.zh-CN.md`, `README.md`, `AGENTS.md`): updated to describe raw-reference context, passive-only rich-content tools, and the new on-demand fetch flow.

## [0.8.2] — 2026-05-16

### Changed

- **Sticker system rollback** (`src/libs/stickers.ts`, `src/libs/ai.ts`, `src/handlers/extract-content.ts`, `src/handlers/index.ts`, `src/libs/proactive.ts`, `src/libs/telegram-image.ts`): removed sticker persistence, sticker descriptions, sticker collection, and semantic selection. Stickers are now selected only by hardcoded emoji→file_id mapping again.
- **Invalid sticker emoji handling** (`src/libs/ai.ts`): when the model picks an emoji without a matching hardcoded sticker, sticker sending is cancelled instead of falling back to another sticker.
- **Sticker migration scripts removed** (`src/scripts/migrate-stickers.ts`, `src/scripts/migrate-sticker-doc-ids-to-unique.ts`, `src/scripts/sync-stickers-to-received.ts`, `src/scripts/rewrite-sticker-descriptions.ts`): deleted obsolete scripts that were only needed for the persistence-based sticker system.

### Removed

- **Sticker storage layer** (`src/libs/sticker-store.ts`) and sticker-related Firestore schema/docs.
- **Sticker description/collection dependencies** (`fluent-ffmpeg`, `ffmpeg-static`, `@types/fluent-ffmpeg`).

## [0.8.1] — 2026-05-14

### Added

- **Persona naming envs** (`src/configs/env.ts`, `src/libs/persona.ts`, prompts/docs): added `BOT_PERSONA_NAME`, `BOT_PERSONA_FULL_NAME`, `BOT_PERSONA_READING` so deployers can customize the bot's in-chat identity without changing code.

### Changed

- **Persona prompt unification** (`src/libs/persona.ts`, `src/libs/system-prompt.ts`, `src/libs/ai.ts`, `src/libs/diary.ts`, `src/handlers/index.ts`): extracted shared persona label/identity helpers and switched prompt strings/help text/status text to use env-driven persona values.
- **Deployment configuration hardening** (`src/configs/env.ts`, `.env.example`, README/docs):
  - `BOT_USERNAME` is now required.
  - Added configurable envs for `DEEPSEEK_BASE_URL`, `CF_AIG_GATEWAY`, `GITHUB_API_BASE`, `GITHUB_API_VERSION`, timezone, logger naming/rate limit, proactive intervals/cooldowns, bot message delay, and buffer save path/interval.
  - `APP_TIMEZONE` now validates IANA timezone format at startup and fails fast on invalid values.
- **Sticker identity migration to `file_unique_id`** (`src/libs/sticker-store.ts`, `src/handlers/extract-content.ts`, `src/handlers/index.ts`, `src/libs/ai.ts`, scripts/docs): sticker documents are now keyed by Telegram `file_unique_id` (stable identity) in both `stickers` and `received_stickers`. Runtime still uses latest `file_id` for send/download.
- **`adoptSticker` context semantics updated** (`src/libs/ai.ts`, docs): tool/input `sticker_id` now represents `file_unique_id` (not `file_id`) to prevent duplicate adoption across mutable file IDs.
- **Migration/sync scripts aligned with unique IDs** (`src/scripts/migrate-sticker-doc-ids-to-unique.ts`, `src/scripts/migrate-stickers.ts`, `src/scripts/sync-stickers-to-received.ts`, `src/scripts/rewrite-sticker-descriptions.ts`): added/updated scripts to migrate legacy document IDs, merge collisions, refresh mappings, and delete old `file_id`-keyed docs.

### Fixed

- **Memory cap consistency during compression** (`src/services/firestore.ts`): `overwriteUserMemories()` now enforces `MEMORY_MAX_ENTRIES` when merging compressed memories with concurrently-added memories, preventing temporary overflow beyond the 30-entry cap.

## [0.8.0] — 2026-05-13

### Added

- **Sticker keywords** (`src/libs/sticker-store.ts`, `src/libs/ai.ts`, `src/handlers/extract-content.ts`). `StickerDoc` and `ReceivedStickerDoc` now include `keywords?: string[]`. `describeSticker()` output changed from raw string to `{ description, keywords } | null`, with a simplified prompt targeting ≤30-char descriptions + 3-5 keywords separated by `|`. Retry on missing pipe separator with fallback prompt. `maxOutputTokens` reduced from 8000 → 800.
- **Two-stage sticker selection** (`src/libs/ai.ts`). `sendSticker` tool now uses compact emoji→keywords index (`😀 开心,庆祝 | 😭 大哭,崩溃 | ...`) instead of embedding full sticker descriptions in the tool description. LLM picks an emoji + keywords, then `execute` pre-filters candidates via `filterStickersByKeywords()` (max 5) and uses Flash to pick the best match from the shortlist. This reduces the per-request input token cost by ~60%.
- **Keyword-based sticker pre-filter** (`src/libs/sticker-store.ts`). `filterStickersByKeywords()` scores stickers by keyword overlap. Falls back to returning stickers without keywords (up to 5) when no keyword match is found, so pre-migration stickers remain selectable via semantic match.
- **`rewrite-sticker-descriptions.ts`** (`src/scripts/`). Migration script to re-describe all existing stickers in Firestore with the new `description|keywords` format.

### Changed

- **`describeSticker` prompt simplified**. Removed complex multi-example format instructions that confused the model. Now uses a minimal 3-line prompt with one example. Added retry: if first attempt yields no `|` separator, retries with ultra-minimal prompt. Falls back to description-only (empty keywords) if retry also fails.
- **`adoptSticker` relaxed**. No longer rejects stickers without keywords. Emoji-only stickers can still be adopted and matched via exact emoji lookup in `sendSticker`.
- **`sendSticker` input schema** changed from `{ description }` to `{ emoji, keywords }`.
- **`getStickerList()` return type** includes `keywords: string[]`.
- **`migrate-stickers.ts`** and **`sync-stickers-to-received.ts`** updated to pass `keywords` in `saveSticker`/`set()` calls.

### Removed

- **`getKeywordIndex()`** (`src/libs/sticker-store.ts`). Dead code — never called.
- **`getStickerFileIdByDescription` unused import** in `src/libs/ai.ts`.

## [0.7.0] — 2026-05-13

### Added

- **Diary system** (`src/libs/diary.ts`, `src/libs/ai.ts`, `src/services/firestore.ts`). `writeDiary` AI tool lets the model record conversational observations in natural language. Observations stored in Firestore `diary/{YYYY-MM-DD}` via `arrayUnion`. Midnight (UTC+8) auto-generates yesterday's consolidated diary using DeepSeek v4 Pro with thinking. Admin `/diary` command in private chat generates today's diary on demand for preview.
- **Hexo blog publishing** (`src/services/github.ts`, `src/configs/env.ts`). Midnight-generated diaries are automatically pushed to the `nyarbot-diary` Hexo blog via GitHub Content API (`PUT /repos/{repo}/contents/{path}`). Uses `GITHUB_TOKEN` and `GITHUB_REPO` env vars (both optional). Hexo front matter with title, date, and tags. SHA-based idempotent updates.
- **GitHub Actions deploy workflow** (`nyarbot-diary/.github/workflows/deploy.yml`). Push to main → `hexo generate` → deploy to GitHub Pages via official `actions/deploy-pages`.
- **dayjs date refactoring** (`src/libs/time.ts`). Centralized timezone-aware date utilities: `now()`, `todayDateStr()`, `yesterdayDateStr()`, `formatTimestamp()`, `formatSystemPromptTime()`. Fixed TZ `Asia/Shanghai`. Replaced all manual `new Date()` offset math across the codebase.

### Changed

- **Private admin handler expanded** (`src/handlers/index.ts`). Now handles `/status`, `/reset`, and `/diary` commands in DM with bot admin.

### Fixed

- **`writeGeneratedDiary` idempotency** (`src/services/firestore.ts`). Changed from `update()` to `set({ merge: true })`, matching `writeDiaryEntry`'s pattern and preventing `NOT_FOUND` if the document doesn't exist yet.

### Added (dependencies)

- `dayjs`

## [0.6.0] — 2026-05-12

### Added

- **Description-based sticker selection** (`src/libs/ai.ts`, `src/libs/stickers.ts`, `src/libs/sticker-store.ts`). The `sendSticker` tool now accepts a Chinese description (chosen from a numbered list) rather than an emoji. Multi-level fallback: exact/substring match → DeepSeek v4 Flash semantic match → emoji extraction → random sticker. Descriptions are the primary selection criterion; emoji is secondary.
- **Sticker-specific `describeSticker` prompt** (`src/libs/ai.ts`). Separate from `describeImage`, focuses on visual content + style + suitable chat context/emotion.
- **Native ffmpeg for animated sticker conversion** (`src/libs/telegram-image.ts`). Replaced `@ffmpeg/ffmpeg` (browser WASM, node-unsupported) with `fluent-ffmpeg` + `ffmpeg-static` (bundled binary). Extracts first frame from webm stickers to webp.
- **`application/octet-stream` detection** (`src/libs/telegram-image.ts`). `convertStickerForGemini` now detects WebM (EBML signature `1A 45 DF A3`) and WebP (RIFF...WEBP) when Telegram returns generic MIME type.
- **Sticker description validation** (`src/handlers/extract-content.ts`, `src/libs/ai.ts`, `src/scripts/migrate-stickers.ts`). Stickers without valid AI-generated descriptions are excluded from both `received_stickers` cache and `stickers` collection. `adoptSticker` rejects stickers with missing/emoji-only descriptions.
- **`getStickerByFileId()`** (`src/libs/sticker-store.ts`). Look up sticker metadata by Telegram file_id for buffer logging.
- **`sync-stickers-to-received.ts`** (`src/scripts/`). Copies all documents from Firestore `stickers` → `received_stickers`.
- **Day of week** in system prompt time display (`_2026年05月12日 周二 22:30 (UTC+8)_`).
- **Video/animation/video_note/document/audio thumbnail description** (`src/handlers/extract-content.ts`, `src/handlers/index.ts`). Telegram provides a free `thumbnail` field (and `cover` for videos) on these media types — a tiny JPEG separate from the full file. The bot now downloads thumbnails via `getFile(thumbnail_file_id)`, describes them through Gemini, and injects type-tagged descriptions (`[视频: desc]`, `[GIF动画: desc]`, `[视频消息: desc]`, `[文件: filename: desc]`, `[音频: title: desc]`) into the AI prompt and conversation buffer. Text-only fallback markers (`[视频]`, etc.) appear when no thumbnail is available. Descriptions are cached in Firestore `images/{file_id}` (shared cache with photos). Reply-to media is also processed. Zero additional dependencies — no ffmpeg needed since thumbnails are pre-generated by Telegram.

### Changed

- **`AiTurnResult.stickerEmoji` → `stickerFileId`** (`src/libs/ai.ts`, `src/handlers/index.ts`, `src/libs/proactive.ts`, `src/app.ts`). The sticker dispatch pipeline now carries the Telegram file_id directly instead of resolving emoji→file_id at send time. Eliminates one layer of lookup.
- **Buffer sticker logs include emoji** (`src/handlers/index.ts`, `src/libs/proactive.ts`). Format changed from `[贴纸: opaque_file_id]` to `[贴纸 😀: file_id]`.
- **`adoptSticker` sends the adopted sticker to chat** (`src/libs/ai.ts`). Sets `stickerFileId` on successful adoption. Tool description now requires calling `send_message` after adopting for an傲娇 verbal acknowledgment.

### Fixed

- **ffmpeg pipe input seek failure** (`src/libs/telegram-image.ts`). `.seekInput()` (input-seeking) replaced with `.seek()` (output-seeking) for pipe compatibility. Previously caused "Seek to desired resync point failed" + "WebPAnimEncoderAssemble() failed" for webm stickers.
- **ffmpeg crash as uncaught exception** (`src/libs/telegram-image.ts`). Error handler moved from pipe stream to ffmpeg command object, plus `try/catch` wrapper.
- **Sticker store initialization race** (`src/app.ts`). `main()` now awaits `stickerStoreReady()` before starting the bot and proactive checker.
- **Migration script misleading truncated log** (`src/scripts/migrate-stickers.ts`). Removed `desc?.slice(0, 40)` so complete descriptions appear in logs.

### Removed

- **`sharp`** (`package.json`, `src/libs/telegram-image.ts`). No longer needed after webp→PNG conversion was dropped (webp passes directly to Gemini now).
- **`@ffmpeg/ffmpeg`**, **`@ffmpeg/core`**, **`@ffmpeg/util`** (`package.json`). Replaced by `fluent-ffmpeg` + `ffmpeg-static`.

### Added (dependencies)

- `fluent-ffmpeg`, `ffmpeg-static`, `@types/fluent-ffmpeg`

### Removed (dependencies)

- `sharp`, `@types/sharp`, `@ffmpeg/ffmpeg`, `@ffmpeg/core`, `@ffmpeg/util`

## [0.5.0] — 2026-05-08

### Added

- **Admin DM logging with crash guards** (`src/libs/logger.ts`, `src/app.ts`). `AdminDmStream` forwards warn/error pino logs to admin via Telegram DM (rate-limited to 1/5s). Added global `uncaughtException`/`unhandledRejection` crash handlers that log fatal before exit.

## [0.4.0] — 2026-05-07

### Added

- **Tool-call architecture** (`src/libs/ai.ts`, `src/handlers/index.ts`). Replaced stream-based output (`streamText` + `sendMessage` + `editMessageText`) with `generateText` + `send_message`/`dismiss` tools. Silence is a first-class structural choice. Inner monologue (raw text without tool calls) is invisible to users.
- **Dismiss retry** (`src/handlers/index.ts`). When triggered (@mention/reply) but model chooses `dismiss`, retries up to 3 times with escalating `[系统提示]` hints. Falls back to `rawText` or random sticker if all retries still dismiss.
- **Sticker fixes in tool-call path**. `sendSticker` without `send_message` correctly returns `action: "send"`. Stickers dispatch after text messages with proper reply references. Proactive path also dispatches stickers.
- **Late-binding prompt** (`src/libs/system-prompt.ts`). Per-turn human-likeness feedback: warns if ≥2 of last 5 bot messages end with `。`, or if average length > 40 chars.
- **Forced web search instruction**. When `needsSearch=true`, appends mandatory `<强制指令>` to ensure model calls `webSearch` before answering.

### Changed

- **Proactive path overhaul** (`src/libs/proactive.ts`). Added `sendSticker`/`sendChatAction`/`sendText` via `ProactiveCallbacks` interface. Typing indicators, message staggering (400ms), and HTML formatting now match the handler path.
- **Dismiss attitude tuning**. System prompt, dismiss tool description, late-binding prompt, and probe prompt all shifted from default-silence to default-participate.
- **Gaudy smiley removed from dismiss tool description**.
- **Dynamic imports in proactive.ts replaced with static imports**.

## [0.3.0] — 2026-05-06

### Added

- **Markdown → Telegram HTML converter** (`src/libs/format-telegram.ts`). Converts bold, italic, strikethrough, code, links, and LaTeX math to Telegram's limited HTML subset. LaTeX symbols, fractions, sqrt, super/subscripts → Unicode. Falls back to plain text on parse failure.

### Changed

- **Goodnight only via `/nighty` command**. Removed `NIGHTY_REGEX` text matching. Only the `/nighty` slash command triggers goodnight timestamp.
- **Gemini vision model upgraded** from `gemini-2.5-flash` to `gemini-3-flash-preview`.
- **Image description prompt enhanced**. Detailed content, OCR text extraction, math problem solving, caption awareness. Max output tokens: 80 → 8000.
- **AI output rendered as HTML** with `parse_mode: "HTML"`. `replyAndTrack()` accepts optional `formatMarkdown` flag. Proactive messages also HTML-rendered.

### Fixed

- **DeepSeek thinking mode multi-step tool call error**. `injectThinking()` now sets `reasoning_content: ""` on assistant history messages when thinking is enabled.

## [0.2.0] — 2026-05-05

### Added

- **Chinese & English documentation**: architecture, configuration, commands/interactions, development.
- **Gemini 2.5 Flash vision** via Cloudflare AI Gateway (`src/libs/ai.ts`). Fresh images pre-described by Gemini before being passed as text to DeepSeek (which has no vision capability).

### Fixed

- **`@ai-sdk/openai` v3 Responses API mismatch**. DeepSeek only supports Chat Completions. Using `provider.chat("model-id")` now selects the correct API.
- **DeepSeek rejecting `json_schema` response_format**. Classification switched from `generateObject` + Zod schema to `generateText` + manual JSON parsing.
- **`@grammyjs/stream` removed**. `sendMessageDraft` returns `TEXTDRAFT_PEER_INVALID` for bots in groups. Replaced with `sendMessage` + `editMessageText`.
- **Web search tool calls not generating final response**. Added `stopWhen: stepCountIs(5)` for multi-step tool execution.

## [0.1.2] — 2026-05-04

### Added

- **Firestore transactions** for `getOrCreateUser()` race-condition safety. Process-local cache with 60s TTL.
- **Image cache TTL** (30 days), lazy expiry on read, startup batch cleanup.
- **Memory cap** (30 entries per user), transactional append+trim.
- **Update dedup** (`src/handlers/update-dedup.ts`): LRU (1024) prevents double-replies.
- **Status command enhancements**: uptime, memory users, cached images, RSS memory.

### Fixed

- **Bot token leaked into LLM prompts** via image URLs. Photos now downloaded as data URLs, never exposed as text.
- **Admin-only commands** (`/reset`, `/status`) now check `tgAdminUid`.
- **ESM import-order crash**. Firestore client lazily initialized (`getFirestore()` after `initializeApp()`).
- **`nightyTimestamp`**: uses `FieldValue.delete()` instead of `null`.
- **`LOVE_REGEX` tightened** to require preposition before `交往`.

### Changed

- **Handler refactoring**. 540-line handler split into focused modules: `constants`, `context`, `match-command`, `extract-content`, `reply-and-track`, `update-dedup`.
- **Morning greeting + AI reply merged** into single response when user @s bot after waking up (`systemHint`).
- **System prompt includes recent-members table** with UIDs for third-party user tools.
- **Runtime uid validation** on `saveMemory`/`setNickname`/`deleteMemory` tools.
- **Silent `.catch(() => {})` replaced with `logger.warn()`** throughout.

## [0.1.1] — 2026-05-03

### Fixed

- **Slash commands missing `@botUsername` suffix support** in groups (`/love`, `/status`, `/reset`).
- **URL extraction using wrong string offsets** for caption entities.
- **Goodnight regex** (`gn`, `nite`) now requires word boundaries to prevent false matches.
- **Trigger detection moved before morning greeting** to prevent double replies.
- **Non-triggered URL content ordering**: now `await`ed instead of fire-and-forget.
- **Replied-to user name** added to reply context for both message and edited handlers.

### Added

- **`/love` command and love confession detection** with `LOVE_REGEX` and `generateLoveRejection()`.
- **URL content extraction** via Tavily's `urlExtract` tool + DeepSeek summarization (`fetchUrlContent()`).
- **`matchCommand()` helper** for reusable command matching.

## [0.1.0] — 2026-05-02

### Added

- **Core AI chatbot** with DeepSeek v4 (flash + pro), thinking mode routing, message classification (simple/complex/tech).
- **Telegram Bot** via grammy with auto-retry.
- **Multi-modal support**: text, images (vision), stickers (Miaohaha pack).
- **Web search** via `@tavily/ai-sdk` with `tavilySearch` tool.
- **Conversation ring buffer** (60 entries/group, 500 chars/entry).
- **Proactive conversation checker** with activity-based cooldown.
- **Goodnight/morning greeting** — `/nighty` command + 8h timer.
- **Image caching** via Firestore (`images/{fileId}`).
- **User memory system** — `saveMemory`/`deleteMemory`/`setNickname` tools.
- **Commands**: `/help`, `/nighty`, `/status` (admin), `/reset` (admin).
- **Edited message handler** for trigger-based re-replies.
- **Pino logger** with pretty printing in dev.
- **Graceful shutdown** on SIGINT/SIGTERM.

### Infrastructure

- TypeScript ESM (`"type": "module"`, `moduleResolution: "nodenext"`).
- Firebase Admin SDK (Firestore persistence).
- Husky + lint-staged pre-commit hooks.
- GitHub Actions CI (typecheck → lint → format-check).
