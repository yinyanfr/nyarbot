# 教学文档站

课程使用 Astro + Starlight，文章位于 `src/content/docs/`。用 Node.js 24.19.0 或更新版本，在 `website/` 运行：

```sh
npm ci
npm run dev
```

检验正式构建与站内搜索时，运行 `npm run build` 后用 `npm run preview` 打开 `/nyarbot/`。

## 维护课程结构

- `src/course.mjs` 是学习阶段和文章顺序的唯一来源，首页路线和侧栏共同使用；文章底部导航由 Starlight 按侧栏顺序生成。
- 文章标题只在 frontmatter 的 `title` 维护，不加「00」「课前」「延伸」等手写章号，不在正文另写「下一章」。
- 新文章需加入课程目录或查阅目录；保留已有文件名和网址，避免破坏收藏及外部链接。
- 只讲当前主线实现，不按发布版本拆分课程。源码链接统一使用 `main`，用函数名和测试名定位，不保留容易漂移的行号；移除或失效的功能同步删改教程。
- `npm run build` 同时检查目录覆盖、标题约定、首页路线、前后页导航、当前源码链接及练习测试名称，防止新增专题时再次失配。

引用机器人源码时，同时核对代码片段、函数名、测试名与当前实现。教学例子只使用合成数据或仓库测试；历史发布和扫描记录留在 Release／PR，不混入当前学习路线。

`.github/workflows/pages.yml` 在 PR 中构建文档，合入 `main` 后发布到 GitHub Pages。Pages 的发布源是 GitHub Actions。
