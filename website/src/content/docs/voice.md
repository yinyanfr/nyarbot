---
title: 日语语音：意图不等于交付
description: 从一句晚安学习工具意图、外部副作用、取消、冷却与失败降级。
---

小林说「晚安」，机器人先回中文文字，再附一句短日语。看似只是调用 TTS，实际要解决：模型决定说话时是否就该合成？新消息来了还能发旧语音吗？发送失败能不能把台词记为已经说过？

本章对应 [`v1.2.0`](https://github.com/yinyanfr/nyarbot/tree/v1.2.0)。基础章节仍使用各自固定快照，不混用行号。

发布检查发现 1.2.0 完整机器人镜像有 5 Critical／65 High，因此暂停部署。1.2.1 安全跟进改用 Debian 13，并将构建所需 npm／npx／Yarn 留在构建阶段，只把 Node 与应用复制进运行镜像。功能测试通过不等于镜像可发布；实际扫描、CI 与部署状态见对应 PR／Release。

1.2.2 又将 Engine 更新为固定 1.3.1 的加固派生镜像，清理编译器／头文件和构建缓存，并显式覆盖旧 NLTK。大量扫描告警可能来自开发头文件与内核源码 CVE 的关联，但不能因此忽略真正的 Python 漏洞。覆盖依赖约束必须披露兼容性边界：此镜像仅验收日语合成，不是上游完整英文前端的替代品。

## 把选择和副作用拆开

```text
模型调用 send_voice（日语台词、风格）
  → 仅登记 VoiceIntent，不请求 Engine
  → 正常文字成功交付
  → 检查授权、冷却和取消
  → /speakers 查固定话者与风格
  → /audio_query → /synthesis
  → 内存 PCM WAV → FFmpeg → Ogg/Opus
  → 主动轮再次检查候选是否过期
  → Telegram sendVoice 成功
  → 才记录台词、风格和活动时间
```

`send_voice` 是模型提出的意图，不是已经完成的事实。普通回答必须保留文字；只有**当前真实消息明确要求学舌／跟读**才可以只发语音。要求读中文时由聊天模型先译成日语。引用「他说跟我读」和「不要跟读」不能获得纯语音授权。

`/nighty` 和睡醒问候已有确定的事件类型，程序直接附默认语音意图，不靠生成文案是否含「早安」来猜。它不增加定时问候，也不创造新的主动插话机会。

## 给外部调用一个预算

| 边界                                       | 原因                             |
| ------------------------------------------ | -------------------------------- |
| 每轮一条，120 字符、30 秒                  | 避免一轮刷出长音频               |
| PCM WAV 6 MiB、Ogg 256 KiB                 | 限量读流，不能先无限下载再检查   |
| 并发 1，总超时 45 秒，编码 10 秒           | 防止堵住运行时和进程堆积         |
| 尝试间隔 15 秒，自发／问候共享 10 分钟冷却 | 失败也占预算，明确请求仅绕过后者 |

四种风格是 `ノーマル`、`あまあま`、`せつなめ`、`ねむたい`。合成 ID 从固定话者的 `/speakers` 查询，不硬编码网页展示的 0～3，不偷偷换声音。

语音编码器和 CodeAct 是两个独立边界：前者只接受管道 PCM WAV 并输出 Opus；后者保留离线文件处理，绝不能为 TTS 打开沙盒网络。两者使用固定校验值的 FFmpeg 9.1。源码构建组件的扫描覆盖有限，不能把「没有扫描发现」解释成「没有漏洞」。

## 失败时，保留已完成的部分

普通回复文字已成功、合成失败：保留文字，不重复发送。纯学舌失败：给简短文字提示。合成成功但 Telegram 发送失败：不能记为已交付。主动轮合成期间新消息到来：丢弃过期音频，而不是为了「不浪费」硬发出去。停机要取消合成及编码，不能让数据库关闭后再写交付历史。

Engine 只收到日语台词，不收到群历史、Token 或数据库。字符检查要求假名，但无法可靠区分夹杂汉字的中日文；翻译自然度仍需真实模型验收。

## 纸上练习

模型登记了一句语音，文字发送失败；另一轮文字成功，但合成后发现主动候选过期。应该发送语音吗？历史里记什么？

<details>
<summary>参考答案</summary>

两轮都不应发送。第一轮普通回复没有完成文字前置条件；第二轮已经失去当前发言资格。都不能写入「已交付语音」记录；第二轮已经成功的文字仍是真实历史。不能通过重跑整个模型回合来补偿，否则可能重复记忆、日记或文字副作用。

</details>

## 沿源码验证

- [`src/libs/voice.ts`](https://github.com/yinyanfr/nyarbot/blob/v1.2.0/src/libs/voice.ts)：授权、预算、合成、编码与取消。
- [`src/handlers/reply-and-track.ts`](https://github.com/yinyanfr/nyarbot/blob/v1.2.0/src/handlers/reply-and-track.ts)：已知问候与交付。
- [`src/libs/proactive.ts`](https://github.com/yinyanfr/nyarbot/blob/v1.2.0/src/libs/proactive.ts)：主动轮过期检查。

在独立练习副本 checkout `v1.2.0`、`npm ci` 后运行：

```sh
npm run build
node --import=./dist/test-setup.js --test \
  dist/libs/voice.test.js dist/handlers/reply-and-track.test.js
python3 -B -m unittest discover -s tools -p 'test_install_kohaku.py'
```

默认测试模拟 Engine，不发 Telegram、不下载模型。真实合成、翻译和 Telegram 播放是另一层验收。部署、模型校验与 **AivisSpeech: コハク** 署名要求见[操作指南](https://github.com/yinyanfr/nyarbot/blob/v1.2.0/docs/voice.zh-CN.md)及[发布回滚](https://github.com/yinyanfr/nyarbot/blob/v1.2.0/docs/release-1.2.0.zh-CN.md)。
