# 1.2.0 发布与回滚

本版本新增可选 AivisSpeech コハク日语语音，并将机器人语音编码器与 CodeAct FFmpeg 升级到 9.1。SQLite 仍为 v7，无新数据库迁移。功能与模型许可证见[语音指南](voice.zh-CN.md)。

**1.2.1 安全跟进**：1.2.0 的机器人候选扫描发现 5 Critical／65 High，因此未切换生产、Release 保持草稿。1.2.1 使用 Debian 13 构建和运行原生模块，只复制 Node 二进制，不携带构建用 npm／npx／Yarn，并安装可用系统安全更新。以下顺序同样适用；扫描和部署结果以 1.2.1 PR／Release 为准，不能沿用旧扫描或风险接受。

**1.2.2 Engine 跟进**：旧 Engine 报 122 Critical／1649 High，未启动。新派生镜像以固定上游 1.3.1 为基础，清理构建组件并修复 NLTK，仅验收日语路径。机器人、worker、派生 Engine 都需按实际镜像 ID 记录扫描；部署以最新补丁版本的 CI、验收与管理员残余风险决策为准。

## 发布顺序

1. 运行 typecheck、lint、格式检查、覆盖率／随机顺序测试、模型安装脚本测试和教学网站构建。PR CI 通过后合并，等待 main CI 和网站发布成功。
2. 构建生产架构的完整机器人和 worker 镜像；扫描它们及固定的 Engine 镜像。保留镜像 ID、完整报告及扫描覆盖限制。新增 Critical／High 风险不能沿用 1.1.1 的风险接受；阻塞时暂停切换，由管理员决定。
3. 保存旧机器人／worker 镜像、broker 路径、Compose 文件和邻居容器 ID。通过 SQLite 在线备份创建快照并验证 `integrity_check`；最终停写备份必须连同 WAL 一致保存并在副本验证，不能修改生产库。
4. 按语音指南安装校验过的模型和 BERT 缓存；只启动新增 Engine，验证健康与四种风格。Engine 不挂载机器人凭据和数据库，不发布宿主端口。
5. 停止的范围仅限 nyarbot；更新配套 broker、worker 和机器人。保留 `compose.yaml`、`compose.local-api.yaml`、`compose.codeact.yaml`，最后追加 `compose.voice.yaml`。不要执行 `compose down`、重启 Docker、Telegram Bot API、twprevbot 或 Ollama。
6. 检查机器人版本、轮询启动、重启次数、Engine 健康、broker 与隔离附件冒烟、数据库完整性，以及邻居容器 ID 未变。把实际结果写入 Release／PR；未执行的验收应明确标为未执行。

## 业务验收

模拟测试不等于真实 Telegram 验收。部署后安排少量真实消息，检查文字先于语音、四种风格、早晚安、明确学舌翻译、冷却与故障文字降级。不要启动相同 Token 的第二个轮询实例；不要用共享宿主做 OOM／PID 压力测试。

## 回滚

- 只关闭语音：移除语音 overlay 的环境覆盖并仅重建 nyarbot。确认机器人不再连接 Engine 后可单独停止 Engine，保留模型缓存。
- 程序回退：一起恢复旧机器人、worker 镜像与 broker 路径，使用原来的三个 Compose 文件；只重建 nyarbot。保留当前 v7 数据库及新增数据，不因为程序回退而恢复旧快照。
- 数据库损坏才走独立恢复流程，先保全当前 DB/WAL，再按[数据库维护](database-maintenance.zh-CN.md)验证恢复；不要把旧备份直接覆盖运行中的数据库。
