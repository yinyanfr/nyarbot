# 1.5.1 部署与回滚

本版按 SQLite v8 的数据边界重新编排后台，修复自身经历误选内部表和授权设定时间列；机器人与网站包版本统一为 1.5.1。**文档不是部署完成凭证**，CI、镜像与上线结果另记对应 PR／部署记录。

## 范围与数据边界

- 独立的自身经历、群内概念、授权设定、旧事件迁移档案；导航分为记忆与内容、内部数据、运行与维护。
- 经历分别筛选生命周期和有效性，completed 不等于失效；规则按状态筛选，按真实创建时间排序。
- 业务编辑仍走带来源／版本校验的投影接口。结构化状态、阶段、来源、迁移档案只读；不直接编辑两份数据，不自动批准历史设定，不补发日记。
- **SQLite 仍为 v8，没有新迁移。** 已完成 v8 重分类的生产不得重跑迁移脚本；旧 v7 安装先按 [v8 指南](memory-v8.zh-CN.md)和 [1.5.0 清单](release-1.5.0.zh-CN.md)处理。

## 发布门禁

1. PR 与最终 main 提交 CI 通过，记录提交 SHA、CI URL。前端构建、服务端测试及桌面／手机 Playwright 应覆盖内部表排在前面、经历／概念分类、筛选、规则创建时间显示和排序。
2. 记录原镜像、候选镜像及扫描结果；与同一漏洞库下的原镜像比较，不引入新增 HIGH／CRITICAL，不把已有无修复项说成零风险。
3. 使用 SQLite backup API 创建机器人库、管理审计库和网站会话库的私有快照并核验完整性；保存现有配置和回退镜像。不要公开配置、数据库、群聊导出或迁移清单。
4. 确认生产工作区无待保留改动，使用 fast-forward 更新到目标 main；保留现有环境变量和 overlays。不得使用强制 reset 覆盖线上修改。

## 切换

前后端须一起更新，不能只替换静态网页，因为本版增加服务端筛选。保留 overlays 顺序，只构建、替换以下两个服务：

```bash
docker compose -f compose.yaml -f compose.local-api.yaml -f compose.codeact.yaml \
  -f compose.voice.yaml -f compose.admin.yaml build nyarbot admin-web
# 完成候选扫描、备份与原镜像保留后再执行：
docker compose -f compose.yaml -f compose.local-api.yaml -f compose.codeact.yaml \
  -f compose.voice.yaml -f compose.admin.yaml \
  up -d --no-deps --no-build --wait --wait-timeout 90 nyarbot admin-web
```

不要重启 Engine、broker、断网 worker、共享 Bot API、Ollama 或 Docker。记录共享容器 ID／启动时间以及 CodeAct 服务状态，切换后核对未改变。

## 验收与证据

- bot 正常 polling、无启动异常／重启循环；管理容器 healthy，本机及公网 HTTPS `/healthz` 成功，未登录 `/api/me` 返回 401。
- 运行包版本为 1.5.1、schema 为 8，`integrity_check=ok`、外键检查无错误；保留现有经历、阶段、来源、归档及新增业务数据，不要求动态业务计数永远等于首次迁移计数。
- 已登录管理员核对自身经历标题／状态、概念、规则创建时间及状态筛选、只读迁移档案；桌面／手机自动化不能替代真实 Telegram Widget 登录和人工移动端验收。
- 不发测试群消息，不调用交付类控制台任务，不批准旧规则或补发日记。真实模型抽取／历史召回、登录和语音未独立人工验收时明确列出；现有前端大 chunk 警告不是本次已解决问题。
- PR／部署记录保存最终 SHA、CI URL、镜像 ID、扫描摘要、私有备份位置及健康结果。创建 tag／GitHub Release 是独立动作，不因版本文件更新而自动存在。

## 回滚

本版不变更 schema，可回退到上一套**兼容 v8**的 bot／admin 镜像并保留当前库；回退前保存现场和新增数据，接受旧后台显示问题可能重新出现。不可回退到 v7 二进制，不用首次迁移前快照覆盖当前生产。网站会话、审计和共享服务保持不变。
