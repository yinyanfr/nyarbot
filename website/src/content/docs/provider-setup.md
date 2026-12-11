---
title: 服务配置对照：先完成 OpenAI，再更换供应商
description: 集中说明完整端点、密钥、协议、模型能力、在线实验与脱敏排障。
---

前置：[第一次调用](../model-call/)。本页是配置手册，遇到配置问题时回来查。文档与模型支持核验于 **2026-12-11**；服务可能更新，实际调用前检查链接中的当前要求。

## OpenAI：一条完整路径

1. 打开 [API 控制台](https://platform.openai.com/)，创建或选择 API 项目，确认计费和消费设置，再创建项目密钥。聊天产品订阅与 API 使用权限需要分别检查。
2. 在**本机终端**设置配置。下面适用于 macOS／Linux 的 Bash 或 Zsh，密钥用隐藏输入读取，不作为命令写进 shell 历史：

```sh
export COURSE_PROTOCOL=responses
export COURSE_ENDPOINT=https://api.openai.com/v1/responses
export COURSE_MODEL=gpt-6-luna
printf '粘贴 API 密钥（输入隐藏）：'
stty -echo
IFS= read -r COURSE_API_KEY
stty echo
printf '\n'
export COURSE_API_KEY
npm run learn:single -- --live
```

输入期间不要录屏。若中断后终端不显示输入，可执行 `stty echo` 恢复。Windows PowerShell 用 `$env:COURSE_PROTOCOL="responses"` 等形式设置非秘密项，密钥通过自己的安全凭据工具注入环境变量。本例不自动读取 `.env`。

`COURSE_ENDPOINT` 是完整请求地址，脚本不补路径。SDK 的 `baseURL` 常只需要 `https://api.openai.com/v1`，两者不能混填。密钥在 Authorization 头，不进入消息正文。

正常时会打印在线提示与完整文本回答；措辞不要求与离线相同。客户端为 Responses 设置 `store: false`、`reasoning: { effort: "none" }`、`max_output_tokens: 800`。这表示应用自行重传历史，不请求该接口的托管响应存储；它不替代服务数据政策。响应可因预算不足变成 incomplete，不能当正常完成。

## 同一套环境变量，两种明确协议

<p class="table-hint">手机上可左右滑动表格，查看完整内容。</p>

| 配置              | Responses 主线                        | Chat Completions 对照                        |
| ----------------- | ------------------------------------- | -------------------------------------------- |
| `COURSE_PROTOCOL` | `responses`                           | `chat-completions`                           |
| OpenAI 完整端点   | `https://api.openai.com/v1/responses` | `https://api.openai.com/v1/chat/completions` |
| 输入              | `input`、developer／user、调用 Items  | `messages`、system／user／assistant／tool    |
| 工具结果          | `function_call_output.call_id`        | `tool.tool_call_id`                          |
| 结构化输出        | `text.format`                         | `response_format`                            |
| 流式完成          | `response.completed`                  | 正常 stop 后 `[DONE]`                        |

不设置协议时保留旧版 `chat-completions` 行为，不根据 URL 猜协议。兼容模式没有自动附加供应商特有的推理和输出参数；须核对模型默认设置。本课 OpenAI 工具练习使用 Responses，避免误用推理续步状态。

## DeepSeek 与 Gemini 对照

| 服务     | 认证与完整端点                                                                                | 本课适配范围                    | 更换时需要核对                                                |
| -------- | --------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------- |
| OpenAI   | Bearer 项目密钥；`https://api.openai.com/v1/responses`                                        | 文本、严格结构、工具和文本流    | 模型支持、输出预算、账户权限                                  |
| DeepSeek | Bearer API 密钥；`https://api.deepseek.com/chat/completions`                                  | Chat Completions 文本／工具子集 | `deepseek-flash` 等当前 ID、默认 thinking、结构约束与续步字段 |
| Gemini   | 兼容端点用 Bearer；`https://generativelanguage.googleapis.com/v1beta/openai/chat/completions` | 已实现的 Chat Completions 子集  | 从模型列表选 ID；工具签名、Schema、推理与流式差异             |

Gemini 原生 `generateContent` 使用不同请求格式与认证配置，本适配器不支持它。不是把原生端点填进 `COURSE_ENDPOINT` 就能使用。DeepSeek 的简单快速响应需要显式关闭 thinking；当前通用兼容客户端不注入该专有字段，因此这张表是接入核对表，不宣称已完成其完整模型能力适配。不要把供应商特有状态转交另一家续步。

查阅 [DeepSeek 首次调用](https://api-docs.deepseek.com/)、[Gemini 兼容接口](https://ai.google.dev/gemini-api/docs/openai)与[OpenAI 迁移说明](https://developers.openai.com/api/docs/guides/migrate-to-responses)。这里不列长期有效价格；成本章节用虚构单价练习计算。

## 向量配置

OpenAI 示例使用独立环境变量；只有你显式赋值才复用密钥：

```sh
export COURSE_EMBEDDING_ENDPOINT=https://api.openai.com/v1/embeddings
export COURSE_EMBEDDING_MODEL=text-embedding-3-small
export COURSE_EMBEDDING_API_KEY="$COURSE_API_KEY"
npm run learn:embeddings -- --live
npm run learn:retrieval -- --live
```

模型 ID 见[向量模型文档](https://developers.openai.com/api/docs/models/text-embedding-3-small)。向量请求不是聊天请求；不设置 `COURSE_PROTOCOL`。`learn:retrieval` 还需要聊天配置。

## 错误排查

CLI 只显示自有错误代码和建议，不打印服务正文、密钥或完整端点。

| 代码               | 含义                         | 下一步                                     |
| ------------------ | ---------------------------- | ------------------------------------------ |
| CONFIG             | 配置不完整、协议或端点不合法 | 检查四个变量、HTTPS 和完整路径             |
| AUTH               | HTTP 401／403                | 检查项目密钥、API 权限和模型访问           |
| RATE_LIMIT         | HTTP 429                     | 到控制台区分额度与频率限制，停止反复盲试   |
| HTTP               | 其他非成功 HTTP 状态         | 检查服务与模型文档；模型不存在也可能在这里 |
| NETWORK            | 连接未建立或传输失败         | 检查网络、DNS 与端点                       |
| PROTOCOL           | 输入或返回形状不受支持       | 检查是否把两种协议混用，以及能力支持       |
| REFUSAL            | 收到拒绝结果                 | 按业务处理拒绝，不当作普通回答             |
| INCOMPLETE         | 输出截断或未正常结束         | 检查预算，不提交部分回答                   |
| TIMEOUT／CANCELLED | 超时／取消                   | 不拼接旧预览；远端是否处理需要另查         |

定位顺序是配置→传输→协议→任务效果。401 不靠修改提示词解决；答案语义错误也不会因为 HTTP 200 就自动正确。文本客户端有分类错误，其他练习的运行时校验可能统一报 PROTOCOL，需结合当前练习的输入条件定位。

## 在线实验记录

为每次实验记录日期、模型 ID、协议、输入样例、判断标准和结果。服务别名可能更新；正式比较还需保存可取得的响应模型版本与配置。先运行小批次，不自动批量尝试多家服务。未运行真实服务的示例只标注预期，不称为实测。
