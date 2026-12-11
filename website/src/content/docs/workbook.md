---
title: 练习册：从补全代码到独立实现
description: 提供四阶段骨架、共用验收和参考答案，逐步撤掉示例支架。
---

能运行参考实现后，再检验自己能否写出来。本页与主课配合，在对应单元完成一个阶段；不要求切换 Git 分支。请在独立教学副本修改，代码都位于 `examples/workbook/`。

## 先运行共用验收

```sh
npm run learn:workbook -- chat
npm run learn:workbook -- chat --starter
```

第一条验收参考实现，应通过。第二条运行 `chat.start.mjs`，原始骨架会以退出码 1 失败；这正是需要补全的作业。填写 `solve()` 后重复第二条，不必修改检查器。

<p class="table-hint">手机上可左右滑动表格，查看完整内容。</p>

| 阶段      | 对应章节     | 修改文件与接口                                         | 需要保证                           |
| --------- | ------------ | ------------------------------------------------------ | ---------------------------------- |
| chat      | 多轮对话     | `chat.start.mjs`：`solve(history,user,answer)`         | 返回新历史，成对追加，不改变旧输入 |
| tool      | 工具调用     | `tool.start.mjs`：`solve(call,execute)`                | 未知工具或错误参数不能触发 execute |
| memory    | 记忆生命周期 | `memory.start.mjs`：`solve(candidate,confirmed,write)` | 明确确认前写入次数为零             |
| retrieval | 检索与评估   | `retrieval.start.mjs`：`solve(expected,actual)`        | 用唯一来源 ID 计算准确率和召回率   |

其他阶段把命令中的 `chat` 换成对应名称。验收样例在 `cases.mjs`；参考答案在 `solutions.mjs`。这些小函数只检验机制，完整的请求、存储和工具代码在 `examples/assistant/`，不把四个函数宣称为成品助手。

## 练习步骤

1. **预测：** 读样例，先写出返回值或应拒绝的情况。
2. **补全：** 只填写当前骨架的 `solve()`，运行 `--starter` 验收。
3. **反例：** 在自己的练习记录中添加一条现有检查器未覆盖的反例，说明理由。
4. **迁移：** 关掉参考答案，从空文件写同类功能，再用你自己的数据验收。

<details>
<summary>参考思路：chat 与 tool</summary>

chat 用展开语法复制 history，再追加两条带角色的消息。tool 先检查名字是否为 lookupNote，再解析 arguments，拒绝额外字段、空字符串和错误类型，最后调用 execute。解析 JSON 不应该触发执行。

</details>

<details>
<summary>参考思路：memory 与 retrieval</summary>

memory 使用严格判断 `confirmed === true`；真值字符串不等于同意。retrieval 把两边 ID 去重，交集数除以返回数得到 precision，除以应找到数得到 recall。空结果在本作业记为零；真实评估对无答案样例还需单独评分。

</details>

## 一次独立实现任务

从零写一个公开书目助手，不复制终端整合文件。使用同一组虚构书目，完成两轮聊天、一个只读查书工具、资料修订和来源展示。先写五个输入及期望结果，再写程序。

必须包含：查无资料、非法参数、重复名称的不同版次、旧记录修订，以及模型输出错误格式。用确定性替身检查程序；配置真实模型后再检查工具选择和回答语义。最后对照[结课任务](../independent-capstone/)提交设计与评估。
