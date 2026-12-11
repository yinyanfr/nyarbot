# 小猫咪也能学会的AI应用工程

课程使用 Astro + Starlight，文章位于 `src/content/docs/`。用 Node.js 24.19.0 或更新版本，在 `website/` 运行：

```sh
npm ci
npm run dev
```

检验正式构建与站内搜索时，运行 `npm run build` 后用 `npm run preview` 打开 `/nyarbot/`。

## 维护课程结构

- 课程面向有传统编程基础、没有 AI 应用经验的读者；目标是独立开发。nyarbot 只是工程参照，不决定知识边界。
- `src/content/docs/curriculum.md` 是能力与知识依赖地图；`practice.md` 说明渐进式项目和验收边界；`independent-capstone.md` 负责整合与场景迁移。正文使用正式教材表述，不保留施工状态或分批更新记录；示例范围、模型效果与生产条件分别说明。
- `src/course.mjs` 是已有文章顺序的唯一来源，`course` 放主课，`cases` 放工程参照；首页路线和侧栏共用。文章底部导航由 Starlight 按侧栏顺序生成。
- 文章标题只在 frontmatter 的 `title` 维护，不加「00」「课前」「延伸」等手写章号，不在正文另写「下一章」。
- 新文章需加入课程目录或查阅目录；保留已有文件名和网址，避免破坏收藏及外部链接。
- 主课不依赖生产源码：先给问题、简单方案及不足，再解释机制、完整例子和练习，最后选读工程案例。传统编程者的自然疑问要在对应位置回答，不用术语索引代替讲解。
- 工程参照只讲当前主线实现，不按发布版本拆分。源码链接统一使用 `main`，用函数名和测试名定位，不保留容易漂移的行号；移除或失效的功能同步删改教程。
- `npm run build` 同时检查目录覆盖、标题约定、首页路线、前后页导航、站内页面与锚点、源码链接、练习命令、测试名称及教学示例，并阻止施工措辞回流。

## 教学项目

在 `website/` 直接运行以下命令；示例只使用 Node 内置能力，不需要安装机器人依赖：

```sh
npm run learn:single
npm run learn:chat
npm run learn:prompt
npm run learn:structured
npm run learn:stream
npm run learn:tools
npm run learn:memory
npm run learn:context
npm run learn:embeddings
npm run learn:retrieval
npm run learn:costs
npm run learn:workflow
npm run learn:delegates
npm run learn:connections
npm run learn:search
npm run learn:media
npm run learn:speech
npm run learn:execution
npm run learn:reliability
npm run learn:approvals
npm run learn:evaluate
npm run learn:trace
npm run learn:assistant
npm run test:examples
```

源码位于 `examples/assistant/`。默认使用固定模拟响应，不联网、不读取真实密钥；它验证程序机制，不证明模型行为正确。接在线服务需显式添加 `--live`，并按 `practice.md` 配置 `COURSE_ENDPOINT`、`COURSE_API_KEY`、`COURSE_MODEL`；只用虚构数据，并设置服务端消费限制。

检查点 A—F 提供独立机制练习，`learn:assistant` 则把当前资料、关键词只读工具、会话、审批、模拟发布与追踪连通。默认内存库；显式 `-- --workspace ./course-workspace` 才持久保存于专属目录，不自动删除。D 使用内置 `node:sqlite` 和专用临时文件，不读机器人配置；上下文预算按序列化字符计数，不是 token。E 默认手工向量，整合版仅关键词检索，离线测试都不能证明模型效果。

可选在线向量实验需要独立 `COURSE_EMBEDDING_*`；`learn:embeddings -- --live` 只编码，`learn:retrieval -- --live` 还需聊天服务。检索索引只存内存，生产后台索引与自动压缩不在示例范围内。教学代码与生产机器人保持独立。

模型与架构选择练习 `learn:costs`、`learn:workflow`、`learn:delegates` 仅离线且拒绝 `--live`：虚构费用计算、固定流程、最多两个隔离的一次性工作者，不是自主多智能体或线上预算系统。微调章节按机制与决策验收，不运行训练。

外部能力练习 `learn:connections` 固定 MCP `2025-11-25` 少量文本方法的内存交换；`learn:search` 只读虚构网页目录；`learn:media` 只构造内置图像请求与字幕资料；`learn:speech` 使用对象替身；`learn:execution` 只解释 count／sum 计划。这五项仅离线且拒绝 `--live`，不是完整 MCP、媒体识别／合成、通用 SSRF 防护或代码沙箱。

可靠性练习 `learn:reliability` 模拟有界只读重试，`learn:approvals` 使用临时 SQLite 验证动作状态与重开后阻止重发，`learn:trace` 只记录有界白名单元数据；不构成生产重试、审批 UI、远端幂等、自动对账或持久审计。`learn:evaluate` 默认故意一题错、四题三过，用来验证评分器；显式 `-- --live` 才发四次真实模型请求并按评分设置退出码。真实效果以读者所选服务上的实验与独立评估记录为准，课程不发布由 Mock 推导的模型成绩。

整合入口 `learn:assistant -- --live` 只切换普通回答，最多十二次请求，每次十五秒，不重试；`/send` 始终模拟、`/evaluate` 始终固定输出。`independent-capstone.md` 包含运行脚本、数据保留边界、迁移练习与端到端验收，不应将参考实现当作生产产品或已经完成的独立作业。

流式示例 `npm run learn:stream -- --cancel` 验证取消后不提交成功历史。结构化示例同时检查本地字段形状与原文包含关系，但不能理解否定等语义，相关反例要保留，不能将来源可追溯误写成事实正确。

引用机器人源码时，同时核对代码片段、函数名、测试名与当前实现。教学例子只使用合成数据或仓库测试；历史发布和扫描记录留在 Release／PR，不混入当前学习路线。

`.github/workflows/pages.yml` 在 PR 中构建文档，合入 `main` 后发布到 GitHub Pages。Pages 的发布源是 GitHub Actions。
