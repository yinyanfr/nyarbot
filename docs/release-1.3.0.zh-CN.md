# 1.3.0 发布与回滚

本版在 1.2.2 上新增可选 React 管理网站，不迁移机器人 SQLite v7，不改变 CodeAct 的断网、gVisor 或附件授权边界。发布结果与镜像摘要记在 GitHub PR／Release，以下是操作清单，不预先声称通过。

## 发布门禁

1. 同步根项目与网站版本为 1.3.0，更新 CHANGELOG、中英文 README、[操作指南](admin-web.zh-CN.md)与[课程](https://yinyanfr.github.io/nyarbot/admin-web/)。
2. 根项目 typecheck、lint、格式、覆盖率、随机测试、迁移工具检查与机器人镜像构建通过；网站后端测试、构建、Playwright 与镜像构建通过；教学网站构建通过。
3. PR 检查通过后合并 `main`，等待合并提交的 CI 和 Pages 发布通过，再用该提交构建生产候选。不要用旧的未提交源码归档部署，也不要将工作分支标成已发布。
4. 记录候选镜像扫描、原生模块加载、运行时健康检查及扫描覆盖限制；已有版本的残余风险接受不自动覆盖新镜像。不要通过忽略告警制造零风险结论。
5. 确认域名解析、现有 wildcard 证书、Cloudflare Full (strict) 及 BotFather `/setdomain`；真实 Telegram 登录需管理员和普通用户分别验收。

## 服务器预检与备份

- 确认生产仓库干净、当前提交和镜像摘要；记录运行容器 ID、重启次数与 broker 状态。重新检查 `127.0.0.1:20911` 空闲、磁盘可用。
- 保留 1.2.2 镜像和现有回滚材料。备份 Compose、Nginx 与私有配置；备份目录权限 0700、配置和数据库 0600，不输出密钥。
- 使用 SQLite 在线 backup API 获取快照，检查 `integrity_check`、`foreign_key_check`、`user_version=7`。切换前停写时再取最终快照，不能只复制活跃主数据库而遗漏 WAL。
- 网站若已有数据，分别快照 `data/admin-web/web.sqlite` 与 `data/admin-audit.sqlite`；机器人每日加密备份不包含它们。
- 随机生成独立 RPC 密钥，目录和权限遵循[管理指南](admin-web.zh-CN.md)。不要覆盖已有密钥或会话库。

## 最小部署范围

保留原有 `compose.yaml`、`compose.local-api.yaml`、`compose.codeact.yaml`、`compose.voice.yaml` 的顺序，最后追加 `compose.admin.yaml`。

只构建机器人与网站，用明确的版本／提交标签保存候选。先验证候选，再用 `up -d --no-deps nyarbot admin-web` 切换。不要执行 `compose down`、全栈 `up --build`、Docker 重启或清理生产缓存。本版无需替换 Engine、broker 或 worker，不要重启共享 Bot API、twprevbot、Ollama。

### 已上线后的查看器增量更新

用户／记忆拆分、可读知识详情与控制台说明属于 `v1.3.0` 之后的增量提交；版本号未变不代表源码相同。以准确提交和镜像摘要标识部署，不移动已有 `v1.3.0` 标签，也不把增量描述写成该标签原有功能。

本次同时修改 `src/admin/database.ts` 的白名单精确筛选（UID、知识类型／状态、修订条目归属），**不能只构建网站**。沿用五份 overlays，仅重建、替换 `nyarbot` 和 `admin-web`。保留现有 RPC 密钥、会话、审计和 SQLite v7；无需迁移 schema 或修改 Nginx。

切换前分别快照机器人、会话和审计数据库，保存当前镜像摘要与共享服务状态。切换后只读检查精确筛选可用、业务列表可读、网页资源及未登录 API 权限；不为验收新增用户、修改记忆、发送备份或补发日记。真实登录与外部交付仍单独人工验收。

安装 `deploy/nginx/nyar.conf` 前保存原站点，执行 `nginx -t` 成功后仅 reload Nginx。网站端口保持 loopback，不直接对公网暴露。登录回调包含签名参数，禁止站点访问日志和缓存。

## 切换后验收

- `/healthz` 本机与公网 HTTPS 均成功；页面静态资源正常，CSP 无 `unsafe-eval`，未登录管理接口 401。
- 通过私有 RPC 做只读版本、表结构、分页读取检查；确认 1.3.0、schema v7 和业务数据仍在，不为验收修改记忆或正式补发。
- 网站非 root、只读根目录、只挂载专用 socket／密钥和会话目录，不持有 Bot Token、完整 `.env`、生产数据库或 Docker socket。
- 检查机器人轮询正常、网站与机器人无重启循环、Engine healthy；共享容器 ID／重启计数与 broker PID／启动时间不变，离线 worker 配置未改。
- 真实 Widget 登录、移动端浏览与有副作用的操作另行记录；未做的项目明确标为待验收。不要为自动化验收冒充用户签发会话。
- CI、Pages、镜像摘要、备份路径、健康检查和真实登录状态写入 Release；创建不可移动的 `v1.3.0` 标签。

## 失败回滚

停止新增网站，恢复原 Nginx 并检查后 reload；恢复旧机器人镜像和四份原有 Compose 配置，仅启动机器人。若源码已切换，用保存的原文件／明确的回滚提交恢复，不能丢弃未确认的运维改动。

保留网站会话、审计与机器人升级后的 v7 数据，**不得用旧快照覆盖新业务数据**。快照用于灾难恢复，不是每次应用回滚的默认步骤。保留失败日志与候选摘要供诊断，不清理旧生产、模型缓存和历史回滚材料。
