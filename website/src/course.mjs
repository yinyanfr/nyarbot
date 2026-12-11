// 主课按知识依赖组织，工程参照独立分组；能力与验收见 curriculum。
// 首页、侧栏和前后页共用此顺序；文章标题在各自 frontmatter 中维护。
export const course = [
  {
    label: "课程与实践",
    description: "先看学习目标与知识依赖，再运行不需要密钥的教学项目。",
    items: ["curriculum", "practice"],
  },
  {
    label: "主课：理解模型并完成第一次调用",
    description: "从参数、词元和采样建立基本认识，再看一份完整的 HTTP 请求和响应。",
    items: ["ai-basics", "model-call", "model-selection"],
  },
  {
    label: "主课：做出连续聊天的应用",
    description: "保存消息历史，表达清楚任务，校验结构化结果，并区分流式预览与完整回答。",
    items: ["conversation", "prompt-design", "structured-output", "streaming"],
  },
  {
    label: "主课：让程序执行模型提出的动作",
    description: "沿完整工具交互理解谁决定、谁执行，以及结果怎样回到下一次请求。",
    items: ["tool-calling", "agent-workflow", "subagents"],
  },
  {
    label: "主课：记忆、上下文与资料检索",
    description: "先保存、修正和删除事实，再控制输入预算，理解向量与完整检索问答链路。",
    items: ["memory-lifecycle", "context-management", "embeddings", "retrieval", "adaptation"],
  },
  {
    label: "主课：连接外部世界并守住执行边界",
    description: "对比 API 与 MCP，追踪网页和媒体的实际输入，分开语音合成、交付与执行权限。",
    items: [
      "external-connections",
      "web-evidence",
      "multimodal-input",
      "speech-delivery",
      "execution-safety",
    ],
  },
  {
    label: "主课：可靠运行、评估与排障",
    description: "控制重试与副作用，用持久审批面对未知结果，再用独立评估与有界追踪检验应用。",
    items: ["reliability", "approval-recovery", "evaluation", "observability"],
  },
  {
    label: "主课：独立结课与迁移",
    description: "运行交互式纵向参考实现，再用自己的场景、失败样例和真实效果验收完成独立作品。",
    items: ["independent-capstone"],
  },
];

export const cases = [
  {
    label: "工程参照：消息、控制与上下文",
    description: "nyarbot 如何处理群消息、调度回合和组织输入；不是主课的前置要求。",
    items: ["message-to-reply", "agent-harness", "context"],
  },
  {
    label: "工程参照：记忆、授权与外部能力",
    description: "对照用户记忆、群内共享知识、审批、外部连接和隔离执行的真实取舍。",
    items: ["memory-rag", "event-concept-memory", "long-term-rules", "mcp", "codeact"],
  },
  {
    label: "工程参照：可靠性与人工控制",
    description: "用自动写群日记、发送日语语音和管理员后台等具体功能，分析恢复与交付。",
    items: ["routing", "diary", "voice", "admin-web"],
  },
  {
    label: "工程参照：源码排障练习",
    description: "追踪 nyarbot 的一次回答；这不替代课程的独立开发结课项目。",
    items: ["capstone"],
  },
];

export const reference = {
  label: "查阅：术语与源码",
  items: ["glossary", "source-map"],
};

export const sidebar = [
  { label: "课程导览", slug: "" },
  ...course.map(({ label, items }) => ({ label, items })),
  ...cases.map(({ label, items }) => ({ label, items })),
  reference,
];
