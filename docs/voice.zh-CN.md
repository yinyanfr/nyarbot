# 日语语音（AivisSpeech / コハク）

语音是附加卖萌功能，不代替正常文字。正常语音回答仍先发文字，再附日语语音；仅当前明确跟读／学舌／“说一句……”请求可只发语音。要求读中文或外语时，由当前聊天模型先翻译成自然日语，外文名字转片假名，不额外调用翻译模型。

早安／晚安默认附一句日语，覆盖主被动 AI 回复、`/nighty` 和八小时后再次发言触发的早安问候。不会新增定时问候。自动问候不再使用固定台词，而是在文字成功发送后，用现有回复模型根据实际问候生成简短日语；早安文字已按用户检索最近三条记忆，语音沿用其中适合公开提及的关心或话题，不额外读取私密记忆，不把过去安排当成今天的事。早安用 `ノーマル`，晚安用 `ねむたい`。明确点播和学舌仍保留所选台词与风格，不自动改写。不自动朗读整段中文。

近期成功交付的问候台词仅在内存中按对象保留三条，并参考全群最近八条，避免对不同人复读；重启清空，最多保留128个对象/时段条目。模型提示避免模板重复，本地拒绝与这些近期台词完全相同的自动问候。生成失败或输出无效时省略语音，保留已经发送的文字，不退回固定录音。

1.4.0 完善「朗读」「继续念」等明确点播：缺少可靠待读内容时先澄清，不凭关键词猜历史台词；引用、否定或解释功能不构成纯语音授权。点播未交付时有简短文字反馈；已成功的纯语音不会再附兜底贴纸。正常回答仍保留文字，不把所有提到「语音」的聊天都改为纯语音。

## Mac 本地

1. 打开 AivisSpeech 图形版，在 UI 安装コハク。
2. 确认 `http://127.0.0.1:10101/docs` 和 `/speakers` 可用。
3. 安装本地 FFmpeg（须支持 libopus），设置：

```dotenv
AIVISSPEECH_URL=http://127.0.0.1:10101
VOICE_FFMPEG_PATH=/opt/homebrew/bin/ffmpeg
```

空 `AIVISSPEECH_URL` 默认关闭语音；GUI 未打开／模型未安装时文字照常工作。不要再运行一份使用相同 Telegram Token 的轮询机器人来测试音色。

## 服务器 Docker（部署前准备，非自动发布）

Engine 使用 `docker/voice/Dockerfile` 从固定 CPU 1.3.1 多架构摘要构建 `nyarbot-aivisspeech:1.3.1-hardened`：安装系统安全更新，移除编译器／开发头文件、构建缓存及全局 pip／uv。机器人自身包含固定源码 SHA-256 的 FFmpeg 9.1，仅启用 PCM WAV → Ogg/Opus 所需组件，不安装 Debian 全量 FFmpeg 依赖链。它与 CodeAct 相互独立，不调用沙盒、不开放沙盒网络或文件导出能力。

**兼容性边界**：上游 Style-Bert-VITS2 为英文前端固定 `nltk<=3.8.1`，其中有已知漏洞。本派生镜像显式覆盖为校验过的 NLTK 3.10.4／defusedxml 0.7.1，只支持本机器人的日语路径；不更改上游依赖元数据，不宣称完整英文前端兼容，也不在启动时运行 `uv sync`。每次更新须重新扫描并真实合成四种风格，不能直接沿用上游镜像或旧版验收。

先安装固定模型（255.33 MB），再启动服务：

```bash
python3 tools/install-kohaku.py data/aivisspeech/Models
# 若自动下载失败，手动下载对应版本 .aivmx 后：
python3 tools/install-kohaku.py data/aivisspeech/Models /path/to/kohaku.aivmx
sudo chown -R 1000:1000 data/aivisspeech
```

脚本只下载固定 UUID 的模型、校验 SHA-256，绝不覆盖不同版本；Hub 更新导致校验失败时应复核新版本，不绕过校验。模型 UUID 为 `22e8ed77-94fe-4ef2-871f-a86f94e9a579`，话者 UUID 为 `5680ac39-43c9-487a-bc3e-018c0d29cc38`，固定模型版本 1.1.0。四种实际合成 ID 从 `/speakers` 按话者 UUID 和风格名查找，不使用网页本地编号 0～3、不退回其他声音。

保留生产原有 Compose 文件，最后追加 `compose.voice.yaml`：

```bash
docker compose -f compose.yaml -f compose.local-api.yaml -f compose.codeact.yaml -f compose.voice.yaml config --quiet
docker compose -f compose.yaml -f compose.local-api.yaml -f compose.codeact.yaml -f compose.voice.yaml build aivisspeech
# 完成派生 Engine 镜像扫描后才启动：
docker compose -f compose.yaml -f compose.local-api.yaml -f compose.codeact.yaml -f compose.voice.yaml up -d --no-deps --no-build aivisspeech
# 模型、BERT 缓存准备好并完成镜像扫描、验收后，才重建机器人：
docker compose -f compose.yaml -f compose.local-api.yaml -f compose.codeact.yaml -f compose.voice.yaml up -d --no-deps --build nyarbot
```

Engine 无宿主端口，只在专用 Docker 网络供机器人访问；不挂载机器人 `.env`、Token、数据库或 Docker socket。CPU 2 核／2 线程、内存 4 GiB，模型及约 650 MB BERT 缓存持久化到 `data/aivisspeech`。初次缓存下载需要出站联网；**这不是 CodeAct 沙盒**。不运行 `compose down`、不重启 Docker 或其他共享服务。

上游完整 Engine 镜像与新增编码器须在发布前单独扫描；此前 CodeAct 的漏洞风险接受不涵盖它们。源码 FFmpeg 的扫描覆盖限制仍适用，不能宣称零漏洞。

## 运行边界和故障

- 稳定的 `send_voice` 工具仅登记意图，模型生成阶段不发消息；发送统一受原有运行时和取消信号控制。主动轮在合成后再次检查对话是否变化，过期音频不发送。
- 日语语言约束由提示词和字符检查共同约束；检查要求有假名，但无法仅靠字符完全区分夹杂汉字的中日文，不是语言识别器。
- 每轮最多一条、120 字符、30 秒。超限拒绝，不截断；PCM WAV 最多 6 MiB，Ogg 最多 256 KiB，流式读取限量。
- 语音生成及合成并发 1，总超时 45 秒，问候台词生成最多15秒且不自动重试，编码子进程 10 秒。服务禁用或冷却中不调用问候模型。明确点播（包括“朗读”“继续念”）、`/nighty` 和独立早安不受冷却限制，也不占用冷却。自发语音尝试间隔 10 分钟，管理网站预听独立间隔 15 秒，失败也计入各自冷却。
- 用内存传递 WAV／Ogg，不保存音频文件、不通过公开 URL 发送、不向 Engine 提供群聊历史或 Telegram 凭据，仅提供待读日语台词。
- 语音失败不撤回或重复已发文字；明确点播未发出时简短文字提示。只在 Telegram 发送成功后将日语台词和风格作为“语音”标记记入历史，正常更新活动时间。
- 停机取消台词生成、合成与编码；主动回合在台词生成后也检查是否过期。清空 `AIVISSPEECH_URL`（Docker 需去掉语音 overlay 的环境覆盖）即可禁用；模型目录可保留，不影响数据库。

## 验收

普通自动化测试使用模拟 Engine，无网络、无真实群消息。已打开 Mac GUI 时可显式运行本地真实合成测试（不发送 Telegram）：

```bash
npm run build
AIVISSPEECH_INTEGRATION=1 node --import=./dist/test-setup.js --test dist/libs/voice.test.js
```

生产部署另行验证四种风格、Telegram 语音气泡播放、文字顺序、早晚安、学舌翻译和故障降级。真实群发送需要明确安排，不由单元测试执行。

## 来源和许可

- [AivisSpeech Engine](https://github.com/Aivis-Project/AivisSpeech-Engine)：`/speakers` → `/audio_query` → `/synthesis`。
- [コハク模型](https://hub.aivis-project.com/aivm-models/22e8ed77-94fe-4ef2-871f-a86f94e9a579)，[ACML 1.0](https://github.com/Aivis-Project/ACML/blob/master/ACML-1.0.md)。署名：**AivisSpeech: コハク**（©Oz Chat/Trippy，CV: ねゆたろ）。不代表原角色或声优本人参与机器人。
- 使用仍须遵守模型许可证的禁止用途，不能借“学舌”规避。模型不随仓库分发。
