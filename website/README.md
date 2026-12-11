# 小猫咪也能学会的AI应用工程

面向有传统编程基础、没有 AI 应用经验的读者，以完整线性课程从模型原理走到独立开发。主课围绕同一个个人资料助手，nyarbot 作为独立工程参照。

## 运行与验证

使用 Node.js 24.19.0 或更新版本，在 `website/` 执行：

```sh
npm ci
npm run dev
```

正式构建与测试：`npm run build`；构建后用 `npm run preview` 打开 `/nyarbot/` 检查正式页面和搜索。教学脚本仅依赖 Node 内置模块，无需先安装网站或机器人依赖：

```sh
npm run learn:single
npm run learn:responses
npm run learn:assistant
npm run test:examples
```

完整命令、模块职责、检查点和在线范围在 `src/content/docs/example-reference.md`；课程顺序只维护在 `src/course.mjs`，首页保持最小开始入口，侧栏和前后页共享课程顺序。

## 内容结构

- `curriculum.md`：八个连续单元、前置、学习成果与验收。
- `practice.md`：首次运行的最小闭环；不堆叠完整命令与文件清单。
- `provider-setup.md`：OpenAI 配置、通用协议对照、DeepSeek／Gemini 核对项和脱敏错误排查。
- `workbook.md`：对应 `examples/workbook/` 的起始骨架、共用验收与参考实现。
- `independent-capstone.md`：Workflow／Agent、当前资料、候选确认、摘要、可选真实向量、持久审批与场景迁移。
- `glossary.md`、`source-map.md`：术语与工程源码查阅。

## 编写约定

每章从具体问题和简单方案出发，说明机制，运行完整例子，再做预测、补全、反例与迁移练习。新术语在首次使用处解释，不以术语表替代教学。数学符号先给直觉和算例，生产常量与复杂部署放工程参照。

保留已有文件名与网址。文章标题在 frontmatter 维护，不手写章号或“下一章”导航。源码链接使用 main，以函数与测试名定位，不固定行号。新增页面加入目录，新增模块和命令更新索引。

## 协议与示例

OpenAI 主线显式设置 `COURSE_PROTOCOL=responses`，使用 `input`／`output` Items；客户端转换成业务使用的消息与工具记录。未配置协议时保留 Chat Completions 兼容行为。`COURSE_ENDPOINT` 始终是完整地址；`COURSE_API_KEY`、`COURSE_MODEL` 配置当前凭据与模型。向量使用独立 `COURSE_EMBEDDING_*`，不自动复用密钥。

默认离线不联网、不读取真实密钥。`--live` 才连接服务；真实请求有期限、不自动重试。Responses 默认关闭额外 reasoning、请求800输出token上限、不使用响应存储。模式与预算见课程正文，客户端仅实现明确子集，不承诺所有兼容服务功能相同。

记忆候选由 `proposeMemory` 提议，操作者确认后才写入；`compactHistory` 成功前不修改旧历史。整合助手默认 Workflow，`--agent` 使用当前 SQLite 的只读工具循环；`--semantic` 要求在线配置，用同一资料作用域建立版本检查索引。发布始终模拟，`/evaluate` 始终固定输出。

## 证据与维护

程序测试、真实模型评价、生产验收分别报告。Mock 不评价理解、识别、语音或规划效果。媒体海报为本站虚构 SVG；可播放声音使用官方外链，不下载或重新分发。没有在线实验就注明未实测，不编造模型成绩。

网站测试检查课程覆盖、旧网址、前后导航、链接与锚点、素材、源码目标、命令与示例清单。修改顺序时更新依赖断言，不用固定旧文案约束教学改写；保留工具授权、来源、预算、取消、版本和未知交付的行为测试。

Pages 由仓库既有 GitHub Actions 发布。本目录的内容改写与本地构建不等于部署，不修改机器人运行代码或生产数据。

## 课程版本共存

重编版保持 `/nyarbot/`，原版 v1 位于 `/nyarbot/v1/`。页头的“选择课程版本”优先跳到另一版同名文章，没有对应文章时回该版首页；两版分别使用自己的目录、静态资源和 Pagefind 索引。

原版固定于 `versions.json` 中的完整 Git 提交。`versions/v1.tar.gz` 保存已构建的静态快照，SHA-256 随清单记录。原版只增加版本导航、归档说明，并把源码引用固定到历史提交，教材正文不跟随主线更新。仅当前教材继续链接 main。

`npm run build` 先构建重编版，再校验并展开原版归档到 `dist/v1/`，最后测试两套站点。Pages 工作流只上传这一份组合后的 dist，不分别部署两版。缺少归档或校验失败会停止发布，避免新版覆盖后丢失旧课程。

仅在确需重新制作历史快照时，使用对应提交与一致的锁文件，在 `website/` 运行 `node scripts/freeze-v1.mjs`；工具从 Git 导出旧网站到专属临时目录，只复用相同锁文件的本地依赖，生成归档后清理。日常构建和发布不执行旧源码，不需要拉取旧分支或安装旧依赖。修改页面集合时同步维护版本清单；禁止用当前教材覆盖 v1 归档。
