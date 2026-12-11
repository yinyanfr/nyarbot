---
title: 管理网站：给 AI 应用一条安全的人工控制链
description: 从 Telegram 登录到业务编辑和异步任务，学习授权、最小权限、版本冲突、外部副作用和发布回滚。
---

机器人记错了小林的喜好。管理员想在网页修正，而普通群友也想登录看看。最容易做的方案是「网页直接连生产数据库，再放一个命令输入框」。为什么 nyarbot 没有这样做？

本章对应 [`v1.3.0`](https://github.com/yinyanfr/nyarbot/tree/v1.3.0)。它新增 React 管理网站，不改变机器人 SQLite v7，也不改变离线 CodeAct。基础章节仍使用原快照。

## 登录不是授权

**认证**回答「你是谁」，**授权**回答「你可以做什么」。旧版 Telegram Login Widget 返回身份与签名；服务器校验签名、时间和一次性挑战后，才创建安全 Cookie 会话。浏览器提交一个管理员 ID，当然不能算证明。

所有用户都能登录，但普通用户只见占位页。管理员由现有 `TG_ADMIN_UID` 决定；隐藏前端菜单不是权限控制，网站 API 和机器人 RPC 都必须再检查。修改操作另需 Origin 与 CSRF 校验，防止其他网站借用用户 Cookie 发请求。

```text
浏览器：React 页面与安全 Cookie
  → 网站：验证会话、管理员、Origin／CSRF
  → 私有 Unix Socket + 独立随机密钥
  → 现有机器人进程：再次验证管理员
  → 白名单业务操作 → SQLite／已有服务
```

网站没有 Bot Token、生产数据库、Docker socket 或完整 `.env`。它只通过窄接口请求现有机器人，不启动第二个 Telegram 轮询。私有 socket 不等于「天然可信」，仍要独立密钥和授权；网站被攻破后也不能因此获得任意 Shell 或 SQL。

## 能看一张表，不等于能任意改它

管理员可分页查看数据库表，但只有用户、记忆、日记、观察、事件／概念和规则等业务数据能通过专用操作编辑。索引、运行记录、迁移和发布账本只读。

直接改索引可能让旧向量覆盖新记忆；直接删发布账本可能使系统重复发日记。因此编辑要复用原有修订、撤销、预算与索引版本规则。已发布日记不能删除，修改正文也不自动重发。

还有一个不显眼的边界：**浏览结果的类型也是接口契约**。SQLite 数值 `importance: 3` 若被文本截断函数转成 `"3"`，JSON 编辑器虽然能展示，写入校验却会失败。1.3.0 只截断文本，保留数字和 NULL；回归测试直接拿浏览结果编辑，避免读写两端各自通过、连起来却坏掉。

同时打开两个页面怎么办？提交必须带修订标识。若机器人或另一个页面先修改了数据，后提交者得到冲突，应重新加载对照，而不是悄悄覆盖。

## 任务提交不是外部交付

预览、备份、补发、索引不是同一种动作。控制台只提供白名单按钮，任务串行执行并返回 ID；音频和图片在详情按需获取，不塞进反复刷新的列表。

日记预览不发布；正式补发可能向 Telegram 和 GitHub 交付。页面超时不等于没有发送，进程重启也不能自动重做未完成任务。任务会被标记为 interrupted；操作者先核对账本和真实目的地，再决定是否重试。

日期同样属于副作用边界。先选 12 月 1 日预览，再打开补发，若控件为空却残留旧状态，就会发错日期。这里每次打开清空日期、控件受状态控制，提交只使用当前显示值。测试不仅看「按钮能点」，还核对实际请求的日期。

## 可诊断，但不泄露

「语义索引未启用」是程序控制的安全原因，可以向管理员展示；服务商异常可能带 URL、凭据或聊天正文，不能原样返回网页。

因此任务失败保留 ID，受控错误显示安全原因，未知错误只显示「内部服务错误」，原始异常留在机器人结构化日志。网页日志只提供有限、脱敏的消息摘要，不包含结构化载荷或堆栈。排障时用 ID 关联，而不是把一切信息搬到浏览器。

## 发布也是一次受控副作用

本版只重建机器人并新增网站，不重启共享 Bot API、Engine、Ollama 或 broker，不给 CodeAct 开网。发布前用 SQLite backup API 快照并校验；合并后等 CI 通过再部署准确提交，网站只监听 loopback，经 Nginx 提供 HTTPS。

应用回滚不等于数据库倒带。回旧镜像时应保留升级后写入的 v7 业务数据，也保留独立的网站会话和审计库。机器人每日加密备份只含机器人数据库，不自动包含后两者。完整步骤见[发布指南](https://github.com/yinyanfr/nyarbot/blob/v1.3.0/docs/release-1.3.0.zh-CN.md)。

## 纸上练习

普通用户直接调用隐藏的管理 API；管理员补发日记后页面断网；另一个页面拿旧版本提交记忆。系统各该怎么做？

<details>
<summary>参考答案</summary>

普通用户应在服务端被拒绝，不能依赖菜单不可见。补发结果未知时按任务 ID 查状态、核对发布账本，不重跑整个任务。旧版本编辑应返回冲突，重新加载对照。三者分别是授权、交付不确定性和并发一致性，不能用一个「确认」弹窗解决。

</details>

## 沿源码验证

- [`admin-web/server/app.mjs`](https://github.com/yinyanfr/nyarbot/blob/v1.3.0/admin-web/server/app.mjs)：登录、会话、CSRF 与权限。
- [`src/admin/server.ts`](https://github.com/yinyanfr/nyarbot/blob/v1.3.0/src/admin/server.ts)：RPC、异步任务与安全失败原因。
- [`src/admin/mutations.ts`](https://github.com/yinyanfr/nyarbot/blob/v1.3.0/src/admin/mutations.ts)：业务白名单与冲突校验。
- [`admin-web/e2e/web.spec.ts`](https://github.com/yinyanfr/nyarbot/blob/v1.3.0/admin-web/e2e/web.spec.ts)：普通用户不取管理数据、日期显示与请求一致。

在独立练习副本 checkout `v1.3.0`，使用根项目 Node 24.19.0 编译并测试机器人管理接口；网站按其 CI 使用 Node 26.15.0：

```sh
npm ci
npm run build
node --import=./dist/test-setup.js --test 'dist/admin/*.test.js'
cd admin-web
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

测试使用隔离数据库和 Widget 替身，不需要生产 Token，不启动群机器人。通过测试不代表真实 Telegram 登录已验收，也不代表镜像没有漏洞；真实登录需 BotFather `/setdomain` 和 HTTPS，镜像扫描与上线证据另记 PR／Release。
