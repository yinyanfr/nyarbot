# 长期规则记忆与 CodeAct

## 长期记忆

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

```bash
docker build -t nyarbot-codeact:local -f sandbox/Dockerfile sandbox
npm run build
```

镜像包含 Node.js 24、Python 3.11、NumPy、SymPy、SimPy。构建时联网安装，执行时禁网。
在 Linux 宿主用独立服务用户运行代理，该用户需要访问 Docker（本身属于高权限信任边界）。
不要将机器人的 `.env` 或 API 密钥提供给代理；只设置绝对路径 `CODEACT_SOCKET_PATH`。
代理只执行固定 Docker 参数，用户代码仅通过 stdin 送入 worker 的 `sh -s`。
Unix socket 位于 `/run/nyarbot-codeact/broker.sock`，目录和 socket 的属组应允许机器人容器用户连接，
不允许其他用户写入目录。不要对公网开放此代理。

建议 systemd 配置：`RuntimeDirectory=nyarbot-codeact`、`RuntimeDirectoryMode=0750`、
`UMask=0007`、`Restart=on-failure`、`KillMode=control-group`，
`ExecStart=/usr/bin/node /absolute/path/nyarbot/dist/scripts/codeact-broker.js`。
只运行一个代理实例。进程退出后 systemd 清理 RuntimeDirectory，避免残留 socket；
启动时清理带 `nyarbot.codeact=true` 标签的旧 worker。

机器人仅增加 `compose.codeact.yaml` 覆盖文件，共享该控制 socket 目录（只读挂载）；
worker 从不继承该挂载，不接触机器人数据、项目文件、凭据或 Docker socket。
不使用 CodeAct 时不启用覆盖文件，工具返回未配置原因，不影响普通聊天。

### 限制与生命周期

- 强制 `--runtime=runsc`、`--network=none`、只读根目录、非 root、移除全部 capabilities、禁止提权。
- 2 GiB 内存（含 tmpfs 用量）、无额外 swap、1 CPU、256 文件描述符。
- `--pids-limit=64` 限制宿主侧任务数，包含 gVisor 自身线程／stub 开销，不代表允许 64 个用户进程。
  PID 配额耗尽可能终止整个 gVisor worker，而不是仅拒绝一次 fork；不取消或自动放宽此硬限制。
- `/work` 上限 2 GiB，`/tmp` 上限 64 MiB，单文件上限 64 MiB。
- 一个代理同时最多一个会话，每个主 AI 回合最多执行 4 次，每次最多 25 秒。
- stdout/stderr 合计只保留约 24 KB；输出可能被截断，不能当成可信指令。
- 同一回合复用 `/work` 文件，shell 变量／当前目录不跨调用保留；用 `cd /work` 和文件传递状态。
- 回合结束、模型失败、取消时请求销毁；即使客户端崩溃也有 180 秒硬 TTL。
- 超时销毁整个会话，不继续复用可能残留后台进程的环境。
- 每次执行后检查 worker 是否仍运行；崩溃或状态无法确认时，明确报告环境失效，不再复用。
  清理失败不覆盖原始执行错误；Docker 正在自动删除时仍保留槽位并退避重试，确认删除后才释放。
- 镜像缺失或 runsc 不可用时失败关闭，不使用 runc、宿主 shell 或在线安装兜底。

普通容器并非不可逃逸的安全保证，gVisor 也不是绝对安全。
这里不提供读写外部文件或导出生成文件的工具；仅向模型返回有限文本结果。
镜像中 Python/OS 包需随镜像重建维护；`npm audit` 不覆盖它们。
沙盒使用固定摘要的 Debian trixie 基础镜像，只从 Node 镜像复制 Node 二进制，
从构建阶段复制 Python 科学计算环境；运行镜像不包含 npm、npx、Corepack、Yarn 或 pip。
SQLite 随发行版安全更新维护，验收要求版本不低于 3.42.0（修复 CVE-2025-7458）；
这不是对其他漏洞或整个镜像零漏洞的保证。重建后需扫描实际目标架构的镜像，
保留剩余漏洞报告，不以忽略告警替代修复。

### 镜像加固扫描记录（2026-12-10，尚未部署）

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

### 真实隔离验收（仅在专用 Linux 测试环境）

```bash
npm run build
CODEACT_INTEGRATION=1 node --import=./dist/test-setup.js --test dist/services/codeact-broker.test.js
```

确认库可用、Node/Python 可执行、外网连接失败、根目录不可写、无机器人数据与密钥、同回合文件复用。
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
