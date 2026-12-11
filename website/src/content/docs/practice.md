---
title: 准备环境：先完成一个最小闭环
description: 用一条无密钥命令开始；明确目录、运行方式、输出和后续实践路线。
---

这一页只解决一件事：让你在自己的终端看到第一次返回。后续每学完一个机制，再增加对应代码。

## 第一步：准备独立练习目录

需要 Git 和 Node.js **24.19.0 或更新版本**，其中 SQLite 练习使用 Node 内置数据库。先运行 `node --version` 检查版本。

已有仓库时进入 `website/`。新建副本可执行：

```sh
git clone https://github.com/yinyanfr/nyarbot.git ai-course
cd ai-course/website
node --version
npm run learn:single
```

无需 `npm ci`、密钥、Telegram 或 Docker。示例只用 Node 内置模块。若提示找不到 `package.json`，检查当前目录是否为 `ai-course/website`；若提示 Node 版本问题，先升级运行环境。

## 第二步：看懂刚才发生了什么

应看到：

```text
离线练习：固定剧本，不访问网络，不读取真实密钥。
你好！这是无密钥预设响应，不是真实模型生成。
```

应用构造了请求，模拟接口返回固定响应，客户端检查后打印文本。电脑没有因此下载或运行大模型。现在打开 `examples/assistant/run.mjs`，找到 `single` 分支，把问题改成另一句话，再运行。

**预测：固定剧本会不会理解新问题？** 不会；这一步检查你是否找到了输入入口。验证模型理解，需要在[第一次调用](../model-call/)接入真实服务。

## 第三步：开始连续学习

从[模型基础](../ai-basics/)继续，按侧栏学习。每章只运行其中给出的命令。工具阶段应看到 `modelCalls: 2`、`toolCalls: 1`；评估阶段的固定输出故意一题错误，预期 `passed: 3`，这是评分器练习。

每完成一个单元，按[练习册](../workbook/)先补代码，再独立改变需求。完整命令、文件职责及检查点 A—F 见[命令与示例索引](../example-reference/)。

## 在线路径怎样开启

OpenAI 是主线，使用 Responses API。按[服务配置对照](../provider-setup/)设置 `COURSE_PROTOCOL`、`COURSE_ENDPOINT`、`COURSE_API_KEY` 和 `COURSE_MODEL`，再显式运行：

```sh
npm run learn:single -- --live
```

只有 `--live` 会使用真实服务。离线模式即使环境中存在密钥，也不会读取它。请求使用虚构资料，每次有期限且不自动重试；输出预算限制单次生成规模，但请求超时或本地取消并不证明远端没有计费。

向量实验另设 `COURSE_EMBEDDING_*`。具体支持哪些命令、发送几次请求，见[索引页](../example-reference/)。

## 整合入口

学完相应机制后运行：

```sh
npm run learn:assistant
npm run learn:assistant -- --agent
npm run learn:assistant -- --workspace ./course-workspace
```

默认 Workflow 与显式 Agent 共用 SQLite 资料。前者由程序决定查询，后者由模型提出只读查询；离线 Agent 仍是固定剧本。发布始终是模拟，`/evaluate` 始终检查固定输出。交互输入、持久目录和在线模式见[结课教程](../independent-capstone/)。

## 运行课程网站

阅读网站不要求自己构建。需要本地预览时，才在 `website/` 执行：

```sh
npm ci
npm run dev
```

正式构建与站内搜索：`npm run build` 后运行 `npm run preview`，打开终端给出的 `/nyarbot/` 地址。

## 结课任务规格

换一个领域，例如项目资料或公开书目，提交：可运行程序、至少一个校验参数的只读工具、带来源且可修正删除的持久资料、上下文和调用预算、正常与失败路径测试，以及独立于 Mock 的评估记录。

还要提交一次排障记录，解释模型、检索、Workflow／Agent 与微调的选择。没有在线实验时明确写未实测。完整验收步骤见[独立结课](../independent-capstone/)。
