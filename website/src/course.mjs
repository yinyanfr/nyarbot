// 首页路线与侧栏共用此顺序；文章标题只在各自 frontmatter 中维护。
export const course = [
  {
    label: "起步：模型与消息",
    description: "区分模型、服务与应用，沿一条群消息找到输入、调度和投递。",
    items: ["ai-basics", "message-to-reply"],
  },
  {
    label: "核心：控制与上下文",
    description: "理解谁决定、谁执行，以及工具结果和不可信资料怎样进入下一次请求。",
    items: ["agent-harness", "tool-calling", "context"],
  },
  {
    label: "资料：记忆与外部连接",
    description: "从个人记忆的混合检索走到搜索、MCP 和多模态，分清证据的来源。",
    items: ["memory-rag", "mcp"],
  },
  {
    label: "进阶：连续性与执行边界",
    description: "让事件能够接续、规则经过审批、代码在隔离环境中执行。",
    items: ["event-concept-memory", "long-term-rules", "codeact"],
  },
  {
    label: "可靠性：恢复与人工控制",
    description: "按失败阶段选择回退，用日记、语音和管理网站理解副作用与交付。",
    items: ["routing", "diary", "voice", "admin-web"],
  },
  {
    label: "实践：综合排障",
    description: "把完整链路画出来，用测试与证据定位问题，而不是只看最终回答。",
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
  reference,
];
