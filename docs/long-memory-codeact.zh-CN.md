# 长期规则记忆与 CodeAct

> 当前 1.5.0 候选使用 SQLite v8；记忆分类、设定槽位和迁移见[记忆 v8](memory-v8.zh-CN.md)。下面的 1.1.x 升级段落是历史配套说明，不是本次部署步骤。1.5.0 不要求重建 broker／worker 或重启共享服务；数据库却需要显式停写迁移，不能沿用旧版“schema 不变”的假设。

## 1.1.0 升级说明

1.1.0 已打标签但因镜像安全告警暂缓部署，Release 保持草稿。
1.1.1 候选改用仅处理本地文件的 FFmpeg 构建；下面的配套升级流程仍适用，不能沿用被拦下的旧候选镜像。
管理员在查看剩余 78 项 High 与扫描覆盖限制后，已授权 CI 通过后恢复 1.1.1 发布部署；最终结果以 Release 与 PR #23 记录为准。

本版本保持 SQLite v7，不新增数据库迁移；下文 v6 指长期规则最初引入的版本，不是当前数据库版本。
发布必须配套更新机器人、宿主 broker 编译产物与 `sandbox/Dockerfile` 构建的 worker 镜像。
旧 broker 不认识附件导入协议，旧 worker 没有文件解析依赖，不能只更新机器人。
部署前保存当前镜像 ID、broker 版本及可恢复的 SQLite 在线备份；保留三个 Compose 文件，
仅对 `nyarbot` 使用 `up -d --no-deps`，不要重启共享 Bot API、Ollama 或其他机器人。
worker 仍使用代理固定的 `nyarbot-codeact:local` 标签；替换该标签后只影响新会话。
在机器人停机、旧会话清理完成后更新 broker，再启动新机器人，避免新旧协议交错。
回退到兼容 v7 的上一版时同时恢复三个组件；回退到 v7 之前必须走数据库恢复流程，不能只换镜像。
完整性检查、真实 gVisor 文件导入／隔离验收和服务日志检查通过后，才将部署记为完成。

## 长期记忆

本节讲授权规则，不是全部长期存储。v8 的 `bot_rules` 支持 `setting_key` 和 `override/supplement`：已授权补丁可覆盖对应默认设定，已有非空槽位必须显式替换，不能覆盖安全、权限与工具约束。经历只描述背景与发展，不提供设定授权；历史设定请求不会因迁移自动生效。

长期规则与群友记忆分开保存在 SQLite v6 的 `bot_rules` 表中，纳入既有数据库备份。
不增加群友记忆容量、保留时间或索引范围。升级前做备份；v5 程序不能直接打开 v6 数据库。

- 管理员本人在当前非转发、非匿名群消息中明确提出的重要纠正，可由 `saveBotRule` 保存。
- 角色设定更新标记为 `persona`，仅接受 `TG_ADMIN_UID` 本人提出。
- 其他用户的普遍正确纠正只能成为候选；个性化／角色设定要求应忽略。
- 候选私聊管理员，附原话、规则、理由、来源和被替换的旧规则，按“批准／拒绝”处理。
- 程序校验真实 Telegram 用户 ID 和私聊 chat ID；模型不能提供审批身份。
- 批准前不进上下文；批准、拒绝和撤销均使用 callback，不解析自然语言回复。
- 生效后私聊管理员，附撤销按钮。撤销的是当前条目，不自动恢复被替换的旧规则。
- 仅有效条目注入后续主回复、主动发言、特殊回复、日记和日记通知。分类、压缩等内部结构化任务不注入角色规则。
- 静态主系统提示词保持不变，批准的规则作为其后的独立系统上下文；不得覆盖安全、权限和工具限制。
- 最多 20 条／4000 字，每条最多 300 字；预算不足拒绝，不自动淘汰管理员规则。
- 待审核最多 20 条，每用户最多 3 条、每分钟最多一条新提议；相同有效／待审核内容去重。

管理员私聊命令：

| 命令             | 用途                                                                |
| ---------------- | ------------------------------------------------------------------- |
| `/longmemory`    | 列出全部有效长期记忆和 ID，补发遗漏的生效通知，并重发待审核候选按钮 |
| `/rules`         | `/longmemory` 的别名                                                |
| `/ruleadd 内容`  | 不经模型，直接增加一条管理员长期规则并发送撤销按钮                  |
| `/ruleforget ID` | 撤销指定有效条目                                                    |

管理员须先与机器人开始私聊。私聊发送失败不会偷偷视作批准；候选留在数据库，用命令恢复审核。
生效通知发送失败不回滚已批准的规则，命令可以补发。审批按钮跨重启有效，重复点击不重复应用。
模型负责识别重要纠正、区分通用规则和角色要求；这是语义筛选，不是安全边界。
非管理员候选即使误分类也不能自行生效，最终由管理员查看完整文本批准。

## CodeAct：可选的宿主侧代理

**不要在机器人容器里执行模型命令，也不要挂载 Docker socket。**
运行环境要求 Linux、Docker 和已注册的 gVisor `runsc`。
参考 [gVisor Docker 文档](https://gvisor.dev/docs/user_guide/quick_start/docker/) 安装；
可能需要重启 Docker，涉及共享服务，必须单独安排维护，不由机器人自动执行。

### 准备（需要运维人员执行；不是部署脚本）

#### 编程绘图与图片发送

CodeAct worker 预装 Node `@napi-rs/canvas`（Canvas 2D）、`three`、`jsdom`、`@resvg/resvg-js`，
Python Pillow、Matplotlib（默认无窗口 Agg）及 Noto CJK 字体；不使用 turtle。
模型只能通过代码绘图，未接入任何模型生图 API。Node CommonJS 可通过 `NODE_PATH`
直接 `require("@napi-rs/canvas")`；ESM 从 `/opt/drawing/node_modules/` 绝对路径导入。
Canvas 使用无窗口 Skia 后端，不依赖 Cairo／librsvg；运行镜像不安装
libxml2、TIFF 或 X11／XRender，避免为编程绘图引入不需要的系统解析及桌面依赖。
Three.js 支持 `SVGRenderer` + jsdom → resvg → PNG，属于基础几何渲染，
不是 WebGL 全功能渲染，不保证纹理、阴影等效果。绘图写到 `/work`；
Matplotlib 缓存位于可写的 `/work/.matplotlib`。

`search_images` 返回本轮登记的网络图片引用；下载沿用 SDK 的逐跳 URL 校验及
Node DNS 校验/连接地址绑定，限制下载大小与时间。`send_images` 可以混合：

- `source=sandbox`、`ref=/work/cat.png`：从当前沙盒导出。
- `source=telegram`、`ref=attachment-N`：当前消息、引用消息或程序提供的真实群附件。
- `source=search`、`ref=search-image-N`：本轮图片搜索返回的引用。

每次及每轮最多 10 张，每张最多 10 MiB，合计最多 40 MiB；
仅接受 PNG/JPEG/WebP，最多 1600 万像素，并遵守 Telegram 图片边长和长宽比限制。
沙盒图片在隔离环境中重新编码为 PNG，保留透明通道、移除元数据后导出。
导出逐级 `openat`/`O_NOFOLLOW`，仅允许 `/work` 下的普通文件，拒绝链接、路径穿越和 FIFO。
普通命令输出仍限制 24,000 字节，图片使用单独的有界响应通道。
单张使用 `sendPhoto`，多张使用 `sendMediaGroup`；只上传字节，不让 Telegram 访问模型提供的路径或 URL。
工具仅登记图片，退出模型回合前先取出字节，再销毁沙盒；现有发送层负责实际交付。
只有 API 成功返回的图片才记入运行时历史，失败发送文字通知，不自动拆散相册重发。
agent 任务仍须用 `send_message` 实质文字交付。
`send_message` 仅登记文字，所有调用（包括文字补答）完成后统一整理：
不超过 5 条原样交付；超过 5 条使用现有回复模型压缩为 1–5 条，保留猫的人设、
主要信息和不确定性，每条内部禁止换行或分段。压缩不调用工具，不写入记忆或日记；
本地校验条数、非空、换行与 Telegram 单气泡长度，最多尝试两次、总计 40 秒。
两次失败仅交付一条简短失败提示，绝不回退发送原队列；取消或 reset 时不发送。
主动、被动及草稿补答路径共用此整理层，既有工具步数和执行预算不变。
历史仍只记录 Telegram 确认发送的最终文字，原始工具调用仅作诊断。
图片工具保持稳定 schema，受现有富内容、媒体和搜索防滥用权限限制；
主动回合不因此获得原先没有的 CodeAct/富内容权限。

绘图依赖在 `sandbox/package.json`/`package-lock.json` 固定，
不向最终 worker 加入 npm/pip。worker 构建时验证 canvas、Three.js SVG、Matplotlib
真实出图及安全导出边界。需要同时更新 worker 镜像、宿主 broker 编译产物和 bot；
仅重建 bot 不会获得新的绘图依赖及导出协议。
macOS Docker Desktop 可以验证镜像构建和绘图库，但没有 `runsc` 时不能当作 gVisor 端到端验收；
不得通过修改生产隔离参数绕过。

```bash
docker build -t nyarbot-codeact:local -f sandbox/Dockerfile sandbox
npm run build
```

镜像包含 Node.js 24、Debian trixie 的 Python、NumPy、SymPy、SimPy，
以及 PDF（pypdf）、Office（python-docx/openpyxl/python-pptx）、图片（Pillow）、
HTML/XML（Beautiful Soup/defusedxml）、EPUB（EbookLib）处理依赖。
命令行提供 `file`、`jq`、`unzip`、`7z`、`ffmpeg/ffprobe`、`safe-extract` 和 `read-epub`。
1.1.1 的 FFmpeg 7.1.6 从上游源码构建，关闭联网、设备与外部库自动发现，
仅显式启用 libx264、libopus 和 zlib；保留本地 H.264／Opus 等处理，不承诺 Debian 完整构建的所有外部编解码器、设备或 XML 播放列表功能。
源码归档 SHA-256 固定在 Dockerfile；其上游 PGP 签名已按官方指纹
`FCF986EA15E6E293A5644F10B4322F04D67658D8` 验证。许可证与构建参数保存在 `/usr/share/doc/nyarbot-ffmpeg/`。
`read-epub FILE` 输出书名、作者、语言和按阅读顺序排列的章节正文，最多 2 万字符，
完整 JSON（含换行）同时限制为 23,000 UTF-8 字节；超限优先保留元数据和较早章节，并标记 `truncated`；
更细的章节选择可通过 Python `ebooklib` 完成。不提供 OCR 或语音转写。
构建时联网安装，执行时禁网；不包含 curl 或在线包安装器。
在 Linux 宿主用独立服务用户运行代理，该用户需要访问 Docker（本身属于高权限信任边界）。
不要将机器人的 `.env` 或 API 密钥提供给代理；只设置绝对路径 `CODEACT_SOCKET_PATH`。
代理只执行固定 Docker 参数，用户代码仅通过 stdin 送入 worker 的 `sh -s`。
Unix socket 位于 `/run/nyarbot-codeact/broker.sock`，目录和 socket 的属组应允许机器人容器用户连接，
不允许其他用户写入目录。不要对公网开放此代理。

建议 systemd 配置：`RuntimeDirectory=nyarbot-codeact`、`RuntimeDirectoryMode=0750`、
`UMask=0007`、`Restart=on-failure`、`KillMode=control-group`，
`ExecStart=/usr/bin/node /absolute/path/nyarbot/dist/scripts/codeact-broker.js`。
只运行一个代理实例，启动时清理带 `nyarbot.codeact=true` 标签的旧 worker。

**socket 父目录必须跨服务重启及 stop/start 保持不变。** Docker bind mount 绑定目录 inode；
默认 `RuntimeDirectoryPreserve=no` 会删除并重建该目录，已运行的机器人容器仍挂着旧空目录，
从而报 `ENOENT`，即使宿主 broker 正常也无法导入附件。
安装仓库中的 systemd drop-in 和 tmpfiles 配置（先确认服务用户为 `nyarbot-codeact`、
服务属组与容器 GID 均为 `1000`；其他部署需调整），保留原 unit 的隔离与权限限制：

```bash
sudo install -d -m 0755 /etc/systemd/system/nyarbot-codeact.service.d
sudo install -m 0644 deploy/systemd/nyarbot-codeact.service.d/runtime.conf \
  /etc/systemd/system/nyarbot-codeact.service.d/runtime.conf
sudo install -m 0644 deploy/systemd/nyarbot-codeact-tmpfiles.conf \
  /etc/tmpfiles.d/nyarbot-codeact.conf
sudo systemd-tmpfiles --create /etc/tmpfiles.d/nyarbot-codeact.conf
sudo systemctl daemon-reload
sudo systemd-analyze verify nyarbot-codeact.service
```

`RuntimeDirectoryPreserve=yes` 覆盖手动 stop/start；`ExecStartPre` 只移除固定的旧 socket，
不删除父目录，处理崩溃残留。tmpfiles 在开机早期创建目录，避免 Docker 自动恢复容器时
bind 源目录尚不存在。`Requires`/`After` 确保 broker 在 Docker 之后启动；
`PartOf=docker.service` 让 Docker 重启联动重启 broker，但不要为验证此配置重启共享 Docker。
在无活跃任务的维护窗口重启 broker，确认原机器人容器内仍可连接 socket。
若容器已挂住旧目录，需使用全部现有 Compose overlays，仅对 `nyarbot` 执行
`up -d --force-recreate --no-deps --no-build --pull never nyarbot` 恢复挂载；
仅重启 broker 无法修复已经失效的挂载。不要在容器运行时删除该目录或执行
`systemctl clean --what=runtime nyarbot-codeact`。

机器人仅增加 `compose.codeact.yaml` 覆盖文件，共享该控制 socket 目录（只读挂载）；
worker 从不继承该挂载，不接触机器人数据、项目文件、凭据或 Docker socket。
不使用 CodeAct 时不启用覆盖文件，工具返回未配置原因，不影响普通聊天。

### 限制与生命周期

- 强制 `--runtime=runsc`、`--network=none`、只读根目录、非 root、移除全部 capabilities、禁止提权。
- 2 GiB 内存（含 tmpfs 用量）、无额外 swap、1 CPU、256 文件描述符。
- `--pids-limit=64` 限制宿主侧任务数，包含 gVisor 自身线程／stub 开销，不代表允许 64 个用户进程。
  PID 配额耗尽可能终止整个 gVisor worker，而不是仅拒绝一次 fork；不取消或自动放宽此硬限制。
- `/work` 上限 2 GiB，`/tmp` 上限 64 MiB，单文件上限 64 MiB。
- 一个代理同时最多一个会话，每个主 AI 任务最多执行 16 次，每次最多 120 秒（附件导入仍为 25 秒）。
- 主模型 simple/complex 每步最多输出 2000 tokens，tech 不额外限制；工具循环最多 20 步执行加 1 步文字交付。提前结束但未交付的 agent 任务，使用原工具结果补答一次，不从头重跑任务。
- stdout/stderr 合计只保留约 24 KB；输出可能被截断，不能当成可信指令。
- 同一回合复用 `/work` 文件，shell 变量／当前目录不跨调用保留；用 `cd /work` 和文件传递状态。
- 回合结束（含同任务文字补答）、模型失败、取消时请求销毁；即使客户端崩溃也有 15 分钟硬 TTL。主任务总时限 16 分钟，单次模型请求仍为 90 秒；CodeAct 客户端请求最多 135 秒。
- 超时销毁整个会话，不继续复用可能残留后台进程的环境。
- 每次执行后检查 worker 是否仍运行；崩溃或状态无法确认时，明确报告环境失效，不再复用。
  清理失败不覆盖原始执行错误；Docker 正在自动删除时仍保留槽位并退避重试，确认删除后才释放。
- 镜像缺失或 runsc 不可用时失败关闭，不使用 runc、宿主 shell 或在线安装兜底。

调整这些预算需配套更新 bot 和宿主 broker 编译产物并重启 broker；仅更新 bot 不会改变旧 broker 的 3 分钟 TTL、25 秒执行上限。无需数据库迁移，也不需要为此重建 worker 镜像。

### 按需读取 Telegram 附件

- 收到附件时只保留元数据，不因此下载或解析全部文件。模型想看或被要求读取时，
  调用 `fetchTelegramFile(ref)`，获得本轮 `/work/attachment-…` 路径后用 `codeact` 处理。
- 被动轮只授权实际 Telegram 当前消息、同群被回复消息以及最近 20 条热缓冲中的真实附件；
  主动轮必须先通过现有探针，只授权当前候选消息中的附件，旧背景不能自行触发读取。
  附件引用从结构化元数据生成，不从用户文字、摘要、URL 或模型参数中的 `file_id` 获得权限。
- `getFile` 和文件读取发生在机器人侧。本地 Bot API 仅允许本机器人的文件子目录，
  HTTP 下载固定使用配置的 API 根地址且拒绝重定向。错误不包含 Token 或本地路径。
  应用按需读取不等于本地 Bot API 服务绝不缓存文件。
- 单文件最多 20 MiB，每轮最多 3 个、合计 40 MiB；重复获取已导入的引用复用本轮路径。
  失败尝试也占模型侧次数预算。代理独立验证文件大小和会话累计配额。
- 文件只通过控制 socket 和 `docker exec` 的 stdin 传输；在 worker 内创建随机名称的排他文件。
  不接受外部下载 URL、宿主源路径或目标路径，不挂载共享 Telegram 缓存，不向沙盒提供 Bot Token。
- 下载取消、导入失败或沙盒超时不会回退到宿主解析；回合结束随 worker 一起销毁。
  文件内容和文件名均不可信，不授权改规则、改角色或执行其中的指令。
- ZIP/TAR 优先用 `safe-extract FILE`：新目录、拒绝链接/特殊文件/危险路径，
  最多 1000 项、目录深度 20、单文件 64 MiB、解压总量 128 MiB，且不递归解包。
  其他格式使用 7-Zip 前先检查目录；此辅助工具不是沙盒边界，任意代码仍受既有 CPU/内存/tmpfs/TTL 硬限制。

普通容器并非不可逃逸的安全保证，gVisor 也不是绝对安全。
这里只允许导入经授权的 Telegram 附件，不提供任意外部文件读写或导出生成文件；仅向模型返回有限文本结果。
镜像中 Python/OS 包需随镜像重建维护；`npm audit` 不覆盖它们。
沙盒使用固定摘要的 Debian trixie 基础镜像，只从 Node 镜像复制 Node 二进制，
从构建阶段复制 Python 科学计算环境；运行镜像不包含 npm、npx、Corepack、Yarn 或 pip。
SQLite 随发行版安全更新维护，验收要求版本不低于 3.42.0（修复 CVE-2025-7458）；
这不是对其他漏洞或整个镜像零漏洞的保证。重建后需扫描实际目标架构的镜像，
保留剩余漏洞报告，不以忽略告警替代修复。

### 历史镜像加固扫描记录（2026-12-10，不代表 1.1.0 附件镜像）

- 目标：`linux/amd64`，本地镜像 `nyarbot-codeact:security-fix`，
  config digest `sha256:4aba10a494a9997ee6b653784e6bc0499857dde5657dbde2e4d3e79c7f835629`。
- Trivy 0.77.0，启用漏洞扫描，不忽略未修复项：
  Critical 0、High 76、Medium 121、Low 87、Unknown 18；
  先前生产镜像报告为 Critical 2、High 107、Medium 212、Low 148、Unknown 19。
  这是两次扫描记录的对比，不代表所有减少项均为补丁修复。
- SQLite 实测 3.46.1，原 CVE-2025-7458 和 CVE-2023-45853 均不再出现在报告；
  npm 内置 tar 随 npm 一并移除。剩余 High 均未列出发行版修复版本。
- 扫描识别了 Debian 系统包与 Python 包；仅复制的 Node 二进制没有独立语言包扫描结果，
  因此不能据此宣称 Node 内嵌依赖或整个镜像零漏洞。
- 本地验证了运行时、科学计算库、SQLite、安装器缺失、非 root、禁网与只读根目录。
  客户端和代理测试 15 项通过；两项真实 gVisor 测试默认跳过，
  新基础系统发布前仍需在专用 Linux 环境执行下面的真实隔离验收。

### 1.1.1 候选扫描与非破坏性验收（2026-12-10，未部署）

- `linux/amd64`，候选镜像 ID：`sha256:be3cb7f958eaff467b8c37998e7565319bd5746434b91fe9e6dea9f7866e6840`。
- Trivy 0.77.0 漏洞扫描：Critical 0、High 78、Medium 124、Low 101、Unknown 20；High 为 24 个不同 CVE，未列出修复版本。
  被拦下的 1.1.0 镜像为 Critical 3、High 97；三项 Critical 对应的系统 libxml2／libmbedcrypto16／librist4 已移除，不是忽略规则。
- Python 的 lxml 仍保留并使用自身 wheel 中的 libxml2；真实验收检查其版本不低于已修复该项 CVE 的 2.11.0，不应把「移除系统 libxml2」解释为完全没有 XML 解析器。
- 扫描仅独立识别 Debian 和 Python 包；复制的 Node 二进制及源码构建的 FFmpeg 没有独立扫描条目，必须按固定源码版本继续维护，不能宣称全镜像零漏洞。
- 非破坏性真实 gVisor 验收通过：二进制导入、EPUB、H.264／Opus 转码及探测、网络协议缺失、断网、只读根目录、无密钥与安装器；未运行共享宿主上的 PID／OOM 压力测试。

非破坏性的候选镜像检查可在 Linux 宿主独立运行，不更改生产 worker 标签：

```bash
CODEACT_INTEGRATION=1 CODEACT_TEST_IMAGE=sha256:候选镜像ID \
  node --test --test-name-pattern='^real gVisor sandbox:' dist/services/codeact-broker.test.js
```

这仅创建测试 worker，不启动 broker 服务；仍需预先编译。不要在共享生产环境执行下面会包含 PID 压力的完整命令。

### 完整真实隔离验收（仅在专用 Linux 测试环境）

```bash
npm run build
CODEACT_INTEGRATION=1 node --import=./dist/test-setup.js --test dist/services/codeact-broker.test.js
```

确认库可用、Node/Python 可执行、外网连接失败、根目录不可写、无机器人数据与密钥、同回合文件复用。
本地辅助工具回归可运行 `python3 -B -m unittest discover -s sandbox -p 'test_*.py'`，
测试环境需安装固定版本的 EbookLib 和 Beautiful Soup。
真实隔离测试也验证二进制附件传入、预装工具可用和 EPUB 阅读；本地 Docker 不可用时不能据此宣称镜像验收完成。
另需运维在专用环境验证 OOM／进程上限／超时及代理异常退出后的清理，不能拿生产共享 Docker 做破坏性测试。
进程压力验收允许 worker 被终止，但必须确认代理及邻居容器正常、旧会话不可复用、
清理无残留，且清理后新会话能正常运行。应采集 runsc 日志及宿主 cgroup 的 `pids.current`、
`pids.max`、`pids.events`，不能仅凭 EOF 判定为 PID 耗尽或宣称 fork 会被优雅拒绝。

## 日记链接

频道发送回调返回 Telegram 消息 ID，按日期保存在既有频道投递记录中；
短日记链接指向带正文的图片，长日记指向正文消息或 `.txt` 附件。
群通知使用该消息链接（公开频道用户名或私有频道 `t.me/c/...`）。
GitHub 继续归档，但不轮询 Pages，也不把 Pages 状态作为完成条件。
旧记录缺少消息 ID 时不伪造链接，不重发已投递日记；私有频道链接需要读者有频道访问权限。
