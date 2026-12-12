# 1.4.0 发布与回滚

本版发布后台简单显示、查看器改进、语音点播与长期规则确认修复。机器人和管理网站版本均为 1.4.0，SQLite 保持 v7，不新增环境变量或迁移。历史 `v1.3.0` 标签不移动。

## 发布门禁

1. 更新中英文 README、CHANGELOG、管理／语音／交互指南和教学网站。课程沿用当前主线与固定 v1 归档，不随应用版本复制归档。
2. 根项目 typecheck、lint、格式、覆盖率、随机测试、迁移工具和机器人镜像构建，以及管理网站服务端测试、构建、Playwright、镜像构建全部通过。教学网站构建及例程测试通过。
3. 四个 npm 项目分别运行 `npm audit --include=dev`。没有已知 npm 漏洞不代表系统镜像或源码构建组件没有漏洞。
4. PR CI 通过后 squash 合并；等待合并提交的 CI 和 Pages 发布通过。候选只从该提交构建，记录提交、镜像 ID、扫描结果与限制。未完成的真实登录、模型与 Telegram 语音交付明确标记待验收。

## 服务器预检与备份

- 核对生产仓库干净、当前提交、Compose overlays、运行镜像和磁盘空间。记录非目标容器 ID／重启次数，以及 `nyarbot-codeact.service` PID／启动时间。
- 保存机器人与网站旧镜像的明确回滚标签。私有备份目录使用 0700；配置与数据库备份使用 0600，不输出 `.env` 或 RPC 密钥。
- 使用 SQLite 在线 backup API 分别快照 `data/nyarbot.sqlite`、`data/admin-audit.sqlite` 和 `data/admin-web/web.sqlite`，检查完整性和外键。机器人 schema 版本取自 `schema_metadata`，须为 7。切换停写后再取最终快照，不直接复制活跃主文件遗漏 WAL。
- 本版不修改生产记忆或补写历史规则；管理员可在上线后用 `/rules` 核对，再自行 `/ruleadd`。

## 最小部署范围

保留现有 overlays 顺序：

```sh
docker compose -f compose.yaml -f compose.local-api.yaml -f compose.codeact.yaml \
  -f compose.voice.yaml -f compose.admin.yaml config --quiet
docker compose -f compose.yaml -f compose.local-api.yaml -f compose.codeact.yaml \
  -f compose.voice.yaml -f compose.admin.yaml build nyarbot admin-web
# 完成候选扫描、原生模块与版本检查，最终快照后：
docker compose -f compose.yaml -f compose.local-api.yaml -f compose.codeact.yaml \
  -f compose.voice.yaml -f compose.admin.yaml up -d --no-deps --no-build nyarbot admin-web
```

只替换 `nyarbot` 与 `admin-web`。保留现有 RPC 密钥、会话和审计；不修改 Nginx，不替换 AivisSpeech Engine、CodeAct worker／broker，不重启共享 Telegram Bot API、Ollama 或 Docker，不执行全栈 `down`、清理旧镜像或模型缓存。

## 切换后验收

- 本机与公网 HTTPS `/healthz`、静态资源、未登录 API 401 和 CSP 正常。
- 只读 RPC 核对版本 1.4.0、schema v7、业务列表可读；不冒充管理员签发网页会话。
- 管理网站非 root、只读根目录、loopback 端口、专用挂载不变。目标容器无重启循环；非目标容器与 broker 状态保持原样。
- 页面测试覆盖桌面／移动端默认模式、仅图标切换、分页双向保留、发布卡片目的地区分；真实 Widget 登录和手机实际体验仍需操作者验收。
- 真实语音需人工安排验证点播、澄清、连续点播、早晚安、冷却隔离与 Telegram 播放。规则确认需验证原始回复链、去重与拒绝错误来源，不为发布验收自动发群消息或改规则。
- 将 CI／Pages URL、镜像 ID、扫描证据、备份路径、健康检查与待验收项记录到 PR／Release；在准确的合并提交创建 `v1.4.0` 标签。

## 回滚

用保留的旧镜像和原 overlays 仅替换两个目标服务。保留升级后新增的 SQLite v7 业务数据、会话与审计；不要默认恢复旧数据库快照。保留失败候选和日志，不删除共享缓存、模型或回滚材料。若需要源码回退，使用明确提交或独立目录，不丢弃服务器未确认的运维变更。
