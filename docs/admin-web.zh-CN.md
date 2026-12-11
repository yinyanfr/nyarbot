# Nyar 管理网站

1.3.0 新增可选管理面，目标入口：<https://nyar.yinyan.fr>。React + Ant Design，CSS Modules，不使用 Tailwind。实际发布状态见对应 Release；本指南不是部署成功凭证。

## 权限与登录

- 所有 Telegram 用户可登录；普通用户只看到占位页，不会写入群成员或记忆。
- 仅 `TG_ADMIN_UID` 可使用后台，网站和机器人管理接口双重授权。
- 采用旧版官方 Telegram Login Widget。在 BotFather 对当前机器人执行 `/setdomain`，填写 `nyar.yinyan.fr`。不要为此切换 OIDC 模式。
- 服务端校验 HMAC、登录时间、一次性登录挑战与签名重放；会话为 8 小时、HttpOnly/Secure Cookie。修改请求需通过 Origin 和 CSRF 校验。
- 网站容器不持有 Bot Token，不挂载生产 SQLite、Docker socket 或完整 `.env`。

## 页面与控制

- 概览：真实 runtime、主动检查健康、24 小时轮次/Token/缓存/延迟统计。
- 数据：所有 SQLite 业务及内部表均可分页查看、搜索、排序、查看结构/外键；业务数据使用专用 JSON 表单编辑，不执行 SQL。
- 可写范围：用户、用户记忆、日记正文、结构化观察、事件/概念、长期规则。其余表只读。
- 记忆、观察、规则遵循修订和撤销语义；知识必须保留真实消息证据，管理员可明确撤销知识。知识索引沿用版本检查。
- 已发布日记不能删除；编辑不自动重发；发布状态账本只读。
- 控制台：主动发言暂停/恢复、日记预览/补发、词云预览、加密备份、四风格日语预听、补齐一批知识索引、重置上下文、诊断。
- 任务串行、防重入；耗时任务异步返回任务 ID。重启时未完成任务标记 interrupted，不自动重做外部发送。
- 语音预听不发送群消息，但共享机器人语音并发和尝试冷却。署名：`AivisSpeech: コハク`。
- 日志为最近 300 条内存摘要（网页最多显示 100 条），每 3 秒刷新，不转发结构化日志载荷/堆栈。
- 主动发言暂停为进程内开关，机器人重启后恢复默认行为。

### 用户、记忆与知识查看器

- 「用户查看器」（`/users`）与「记忆查看器」（`/memories`）为独立入口。用户详情内有分页个人记忆列表，可继续进入该用户的完整记忆视图。
- 记忆查看器按昵称选择用户；选项显示「昵称（UID）」以区分同名用户，无昵称时显示 UID。筛选按 UID 精确匹配，可叠加正文搜索；每条记忆显示所属用户，并可跳转用户详情。
- 记忆默认按记录时间倒序。业务列表的真实数据库字段支持服务端排序；切换排序回到第一页。知识标题、摘要等从 JSON 派生的字段不提供虚假排序。
- 「事件与概念」统一展示知识正文，详情以中文字段和表格呈现，并按条目展示修订历史与向量索引状态。三者分别是业务知识、历史版本和检索产物，不是需要手动去重的三份正文。
- 「数据库」仍保留所有原始表入口，用于核对结构、外键和只读内部数据。关联跳转会清空原列表的页码、搜索和排序；详情中的外键跳转携带目标字段和值。
- 详情以人类可读方式展示，不改变编辑协议：业务编辑仍使用专用 JSON 表单，保留修订、撤销和版本冲突校验。日期使用网站展示格式，JSON 数值不可改成字符串。

### 控制台操作的实际效果

点击卡片按钮只打开配置／说明窗口，**不立即执行**。核对日期、目的地及效果，输入「确认」后点击执行按钮才会创建任务；取消窗口不提交。

| 操作             | 最终执行按钮       | 实际效果                                                                     |
| ---------------- | ------------------ | ---------------------------------------------------------------------------- |
| 暂停主动发言     | 确认暂停主动发言   | 修改进程内主动状态，保留被动回复；不撤回已发消息                             |
| 恢复主动发言     | 确认恢复主动发言   | 恢复并重新调度主动检查，不保证立即发言                                       |
| 日记预览         | 生成日记预览       | 调用模型，仅网页预览，不保存、不发布                                         |
| 补生成／补发日记 | 确认补生成并发布   | 昨天及更早日期，保存数据并按账本补齐真实外部交付                             |
| 词云预览         | 生成词云预览       | 仅网页查看，不发送群消息                                                     |
| 加密数据库备份   | 创建并私信备份     | 写入加密备份并私信管理员，不包含网站会话和审计库                             |
| コハク语音预听   | 合成预听音频       | 仅网页播放，共享机器人语音并发及 15 秒尝试冷却                               |
| 补齐知识索引     | 处理一批知识索引   | 调用嵌入服务，写入一批最多 8 条知识索引，不索引原始群聊                      |
| 清空会话上下文   | 确认清空会话上下文 | 与 `/reset` 一致，清空短期历史和摘要，保留长期用户记忆、事件及概念；忙时拒绝 |
| 运行诊断         | 执行只读诊断       | 仅检查，不自动修复、不重启服务、不发送消息                                   |

任务结果中的结构化数据以可读字段展示，音频和词云在详情播放／查看。预览不等于零成本：模型、嵌入和语音请求仍会使用对应资源。

## 第一次操作

1. 用 Telegram 登录。普通用户进入占位页是正常权限结果；管理员身份必须与机器人 `TG_ADMIN_UID` 一致。
2. 在「概览」确认版本、运行时间和 runtime 状态。统计取自最近 24 小时持久化轮次，不是费用账单。
3. 优先在「用户查看器」「记忆查看器」「事件与概念」查找业务条目并查看可读详情；需核对原始表时进入「数据库」。内部表只读；业务表编辑前保留原值，按表单提示填写专用业务字段。数字须保持 JSON 数值，不加引号。
4. 编辑提交带版本校验；冲突时重新加载核对，不要直接覆盖。记忆、观察和规则的删除通常是撤销，不等于物理清理全部历史。
5. 在「控制台」先用诊断或预览验证链路，再执行交付类任务。每次打开任务都会清空日期；核对界面显示的日期，并输入「确认」。省略日期的语义以任务说明为准。
6. 提交后查看任务 ID 和详情。受控失败显示原因，未知异常只显示内部错误；用任务 ID 到机器人结构化日志定位。不要把原始日志公开粘贴。

补发日记、加密备份可能发送 Telegram 消息或提交 GitHub；它们不是预览。编辑日记正文不会触发重新发布。失败或重启后先核对发布账本与真实交付，再决定重试，避免重复副作用。暂停主动发言不会停止被动回复，也不会撤回已发出的内容。

## Docker Compose

先备份当前配置与数据库，再创建专用目录及随机密钥（不要打印密钥）：

```bash
install -d -m 0750 -o 1000 -g 1000 data/admin-runtime
install -d -m 0700 -o 1000 -g 1000 data/admin-web
openssl rand -hex 32 > data/admin-runtime/key
chown 1000:1000 data/admin-runtime/key
chmod 0400 data/admin-runtime/key
```

将 `compose.admin.yaml` 加在现有生产 overlays 后面；保留原有 local-api、codeact、voice 配置：

```bash
docker compose -f compose.yaml -f compose.local-api.yaml -f compose.codeact.yaml \
  -f compose.voice.yaml -f compose.admin.yaml build nyarbot admin-web
docker compose -f compose.yaml -f compose.local-api.yaml -f compose.codeact.yaml \
  -f compose.voice.yaml -f compose.admin.yaml up -d --no-deps nyarbot admin-web
```

仅绑定 `127.0.0.1:20911`；部署前重新核对该端口未占用。网站镜像用固定 Node 26.15.0，非 root、只读根目录、资源限额。构建阶段安装 Python、make 和 C++ 编译器供 `better-sqlite3` 编译，运行阶段不复制工具链，但保留 Node 所需的 `libatomic1`。镜像构建最后以非 root 用户实际启动 Node 和内存 SQLite，避免只构建不检查运行库。机器人仍使用原有运行时及依赖。

管理 socket 位于 `data/admin-runtime/admin.sock`，机器人读写、网站只读挂载目录；访问还需独立随机密钥。服务只提供白名单 RPC，不提供 Shell、任意 SQL、文件访问或重启其他服务的能力。

审计与任务记录在 `data/admin-audit.sqlite`，会话在 `data/admin-web/web.sqlite`；二者不改变生产机器人数据库 schema v7。已有机器人加密备份仅覆盖机器人数据库，部署/运维备份需要另行包含网站数据和审计（SQLite 应使用在线快照或停写备份）。

## Nginx

配置模板：`deploy/nginx/nyar.conf`，复制到服务器 `/etc/nginx/conf.d/nyar.conf`。

复用 `/etc/nginx/ssl/yinyan.fr/{cert,key}.pem`，并引用服务器现有的 Cloudflare 可信代理列表 `garden-cloudflare.conf`。若移植到其他服务器，需换成该服务器维护的可信代理列表，不能信任任意来源的 Cloudflare 请求头。

```bash
nginx -t
systemctl reload nginx
```

Cloudflare 应使用 Full (strict)，不要对登录或 `/api/*` 配置 Cache Everything。签名回调带查询参数，Nginx 禁止记录该站点 access/error log；浏览器 Referrer-Policy 为 no-referrer。

## 本地开发与验证

```bash
cd admin-web
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

`npm run dev` 的 API 代理到 `127.0.0.1:20911`。真实 Widget 登录必须使用 BotFather 允许的 HTTPS 域名，生产 Cookie 不会为 HTTP 开发环境降级。浏览器测试使用独立 mock 进程，不启动 Telegram 轮询。

新增依赖在实施时从 npm Registry 查询 `latest` 并使用精确版本及 lockfile；不采用预发布版本，也不为新增网站无关升级现有机器人依赖。

## 上线验收与已知限制

- 本机及 HTTPS `/healthz` 正常，未登录 `/api/me` 和管理 API 返回 401；页面 CSP 不含 `unsafe-eval`。
- 管理员与普通用户分别进行真实 Telegram 登录；普通用户不能从直接 API 请求绕过权限。自动化测试使用 Widget 替身，不能代替真实回调验收。BotFather `/setdomain` 需由机器人所有者确认。
- 核对机器人版本、SQLite v7、业务表可读及网站无 Bot Token／生产数据库挂载；共享容器、broker 和断网 worker 保持不变。
- 网站 JS 当前仍有构建体积警告；不影响构建通过，但首次加载较大。日志是有限内存摘要，不能代替持久化运维日志。
- 逐项发布门禁和备份／回滚步骤见[1.3.0 发布指南](release-1.3.0.zh-CN.md)。

## 回滚

停止网站容器；移除 Nginx 站点或恢复原配置并 reload。恢复部署前机器人镜像和 Compose overlays，仅重建 `nyarbot`。保留机器人数据库 v7 的新增业务数据以及网站会话/审计文件；不要恢复旧数据库覆盖新数据。无需重启 Engine、broker、Telegram Bot API、Ollama 或 Docker。
