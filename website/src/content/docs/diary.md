---
title: 案例：会补发的日记流水线
description: 用 GitHub 推送故障理解结构化输出、持久化阶段、重试和已完成步骤去重。
---

> 工程参照：先完成[对应主课](../approval-recovery/)，再用本篇观察 nyarbot 的实际取舍。练习使用独立副本和合成资料。

假设小林和群友讨论了一次观星活动，这段讨论成了日记的素材。过了午夜，机器人写完日记并发到 Telegram 频道，但推送 GitHub 失败了。重试时是从头再写一篇、再发一次频道，还是只补上失败的步骤？这类问题适合用**持久化工作流**解决：步骤由程序编排，进度写进数据库，进程重启后依然能读取。

## 先把素材、正文、发布记录分开

```text
writeDiary 工具 → SQLite 中的结构化观察
  → 定时任务选定日期 → 模型生成日记 → 保存正文
  → Telegram 频道发布 → 保存返回的消息 ID
  → GitHub 提交（配置启用时）
  → Telegram 群导读，优先附频道消息链接
```

**结构化观察**是带字段的素材记录，可以修改或撤回。例如「群友讨论了观星器材」是一条素材，还不是带叙事的正文。模型用素材写出正文后，应用先保存成稿。再次运行时复用它，避免同一天在频道与网页上出现因重复生成而不同的版本。

频道全文、GitHub 提交和群内导读各有独立状态。当前日记流程不等待 GitHub Pages 就绪：群导读链接来自频道投递时保存的消息 ID，而不是猜测网页是否已经上线。没有可确认的频道消息 ID 时，不伪造链接。

[源码：发布编排与频道链接](https://github.com/yinyanfr/nyarbot/blob/main/src/libs/diary.ts)，定位 `generateYesterdayDiary`、`channelPublicationLink` 和 `deliverDiaryNotification`。发布账本结构见 [`database.ts`](https://github.com/yinyanfr/nyarbot/blob/main/src/services/database.ts)。

## GitHub 失败，不必重做频道和导读

假设频道投递成功，但 GitHub 第一次提交失败。对照两次执行：

| 阶段     | 第一次执行                             | 第二次补发                             |
| -------- | -------------------------------------- | -------------------------------------- |
| 正文     | 生成并保存。                           | 读取已有正文，不重新生成。             |
| 频道     | 发送并保存投递状态。                   | 跳过已完成投递。                       |
| GitHub   | 推送失败，未记录成功。                 | 再次尝试，成功后保存状态。             |
| 群导读   | 仍可发送，链接使用已确认的频道记录。   | 已发送则跳过，不因 GitHub 恢复而重发。 |
| 整体结果 | `publish_incomplete`，还有未完成步骤。 | `published`，本例中的步骤已完成。      |

这不是「一个步骤失败，所有步骤都撤销」。外部消息发出去后，应用不能假装它没有发生。工作流需要记住已经完成的部分，再继续处理剩余目标。

## 重跑会不会产生两次副作用？

**副作用**是操作在程序外留下的改变，比如群里多了一条消息。** 幂等性（idempotency）**是指同一个动作执行多次，效果与执行一次相同。这里按已确认进度跳过，可避免大多数重跑重复操作，但不保证严格「恰好一次」（exactly once）。

想象 Telegram 已经发出导读，进程在写 SQLite 的「已发」标记前退出。重启后应用看到的是「尚未记录成功」，仍有机会再发。外部服务和本地数据库没有一个共同的提交时刻。因此结果不确定时要核对账本与真实目的地，不能把页面超时当成「一定没发」。

同样，频道记录若只有成功标记、没有消息 ID，程序可以跳过重复投递，却不能由此编造频道链接。**知道动作完成**与**知道如何定位结果**也是两件事。

## 动手看

打开 [`diary.test.ts`](https://github.com/yinyanfr/nyarbot/blob/main/src/libs/diary.test.ts)，搜索 `manual retry resumes a saved diary after GitHub fails`。预测两次运行后正文生成次数、频道投递次数、GitHub 推送次数和导读次数。

<details>
<summary>参考答案</summary>

正文只生成一次，频道只发送一次，GitHub 尝试两次，导读只发送一次。第二次恢复已有正文和投递进度，只补齐 GitHub。

再读 `new diary notifications link to the persisted channel message`：测试用一个只要调用就失败的 Pages 检查替身，确认当前流程不等待网页，并验证导读使用保存的频道消息链接。`Pages is never checked` 还验证旧频道记录缺少消息 ID 时不会虚构链接。

这些测试验证程序的阶段判断与替代服务交互，不证明真实 Telegram 或 GitHub 一定可用，也没有消除外部成功但本地尚未记录的崩溃窗口。

</details>
