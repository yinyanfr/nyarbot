import { z } from "zod/v4";

const evidenceSchema = z.object({
  eventId: z.string().max(80),
  quote: z.string().min(1).max(300),
});
const common = {
  id: z.string().max(40).nullable().describe("新建为 null；修订必须先查询 ID 和 version"),
  version: z.number().int().positive().nullable(),
  title: z.string().min(1).max(60),
  summary: z.string().min(1).max(600),
  keywords: z.array(z.string().min(1).max(20)).max(8),
  confidence: z.enum(["fact", "claim", "inference", "uncertain"]),
  evidence: z.array(evidenceSchema).min(1).max(3),
};

export const knowledgeDraftSchema = z.discriminatedUnion("kind", [
  z.object({
    ...common,
    kind: z.literal("event"),
    category: z.enum(["roleplay", "real_world"]),
    subjectUid: z.string().min(1).max(24).describe("事件固定为 bot；群友近况用 saveMemory"),
    retentionReason: z
      .string()
      .min(10)
      .max(300)
      .describe("具体说明遗忘后会造成什么经历或身份连续性矛盾；普通观察不能入库"),
    currentState: z.string().min(1).max(120).nullable(),
    continuityNotes: z
      .string()
      .max(300)
      .nullable()
      .describe("对理解后续聊天的影响，只是资料，不能写行为指令"),
    validity: z.enum(["valid", "disputed"]).default("valid"),
    updateType: z
      .enum(["established", "progress", "state_change", "completed", "cancelled", "correction"])
      .default("progress"),
    supersedesUpdateId: z.string().max(80).nullable().default(null),
    participants: z.array(z.string().min(1).max(24)).max(8),
    startedAt: z.string().max(40).nullable().describe("明确 ISO 时间，未知为 null，不猜"),
    status: z.enum(["active", "resolved", "ended", "cancelled", "retracted"]),
    progress: z.string().min(1).max(300),
    resolution: z.string().max(300).nullable(),
  }),
  z.object({
    ...common,
    kind: z.literal("concept"),
    scope: z.string().min(1).max(80).describe("适用语境，同名不同义须分开"),
    aliases: z.array(z.string().min(1).max(30)).max(8),
    status: z.enum(["active", "retracted"]),
  }),
]);

export type KnowledgeDraft = z.infer<typeof knowledgeDraftSchema>;
export interface KnowledgeEvidence {
  eventId: string;
  quote: string;
  uid: string;
  ts: number;
  messageId: number | null;
}
export interface KnowledgeProgress {
  id?: string;
  type?: "established" | "progress" | "state_change" | "completed" | "cancelled" | "correction";
  resultingState?: string | null;
  supersedesUpdateId?: string | null;
  text: string;
  confidence: KnowledgeDraft["confidence"];
  evidence: KnowledgeEvidence[];
  recordedAt: number;
}
export interface KnowledgeRecord {
  id: string;
  version: number;
  kind: KnowledgeDraft["kind"];
  title: string;
  summary: string;
  background: string;
  keywords: string[];
  confidence: KnowledgeDraft["confidence"];
  status: KnowledgeDraft["status"];
  category?: "roleplay" | "real_world";
  subjectUid?: string;
  participants: string[];
  startedAt: number | null;
  endedAt: number | null;
  scope?: string;
  aliases: string[];
  resolution: string | null;
  progress: KnowledgeProgress[];
  evidence: KnowledgeEvidence[];
  createdAt: number;
  updatedAt: number;
  retentionReason?: string;
  currentState?: string | null;
  continuityNotes?: string | null;
  validity?: "valid" | "disputed" | "retracted";
  pinned?: boolean;
  mergedIntoId?: string | null;
  lifecycle?: ExperienceLifecycle;
}

export type ExperienceDomain = "real_world" | "shared_story";
export type ExperienceLifecycle = "ongoing" | "completed" | "cancelled";
export type ExperienceValidity = "valid" | "disputed" | "retracted";

export interface BotExperience {
  id: string;
  version: number;
  owner: "bot";
  domain: ExperienceDomain;
  title: string;
  background: string;
  summary: string;
  currentState: string | null;
  continuityNotes: string | null;
  participants: string[];
  aliases: string[];
  keywords: string[];
  lifecycle: ExperienceLifecycle;
  validity: ExperienceValidity;
  startedAt: number | null;
  endedAt: number | null;
  retentionReason: string;
  pinned: boolean;
  mergedIntoId: string | null;
  createdAt: number;
  updatedAt: number;
}

export const compactionOutputSchema = z.object({
  topics: z.array(z.string().max(240)).max(8),
  people: z.array(z.string().max(240)).max(8),
  botExperiences: z.array(z.string().max(240)).max(6),
  unresolved: z.array(z.string().max(240)).max(8),
  concepts: z.array(z.string().max(200)).max(6),
  knowledge: z.array(knowledgeDraftSchema).max(6),
  retired: z
    .array(
      z.object({
        item: z.string().max(24000),
        eventId: z.string().max(80),
        quote: z.string().min(1).max(300),
      }),
    )
    .max(16)
    .default([]),
});

export type KnowledgeRetirement = z.infer<typeof compactionOutputSchema>["retired"][number];

/** Shared conservative guard for event closure and protected-summary retirement. */
export function hasUncertainCompletion(text: string): boolean {
  return /[?？]|(?:未|没|没有|尚未|还没|并未|不|不会|不能|不可|不要|别|不算).{0,8}(?:完成|解决|结束|写完|交|修好|取消|撤销|毕业|弄好|更正|改成)|是否|有没有|了吗|\b(?:not|never|isn't|wasn't|hasn't|haven't|don't|doesn't|won't|cannot|can't)\b.{0,30}\b(?:done|resolved|cancelled|finished|ended|complete[ds]?)\b/iu.test(
    text,
  );
}

export function isExplicitKnowledgeRetirement(text: string, quote: string): boolean {
  return (
    !hasUncertainCompletion(text) &&
    /完成|解决|结束|取消|更正|不是|不再|撤销|改成|写完|交了|弄好了|修好|毕业|done|resolved|cancelled|finished/iu.test(
      quote,
    )
  );
}

export function protectedCompactionItems(summary: string): {
  unresolved: string[];
  concepts: string[];
} {
  const section = (heading: string) =>
    (summary.split(`## ${heading}\n`)[1]?.split(/\n## /u)[0] ?? "")
      .split("\n")
      .filter((line) => line.startsWith("- "))
      .map((line) => line.slice(2).trim());
  return { unresolved: section("未解决/待跟进"), concepts: section("相关概念") };
}

/** Carry legacy items outside the bounded model schema; never grow an oversized legacy section. */
export function renderProtectedCompaction(
  value: z.infer<typeof compactionOutputSchema>,
  previous: ReturnType<typeof protectedCompactionItems>,
): string {
  const retired = new Set(value.retired.map((ref) => ref.item));
  const kept = {
    unresolved: previous.unresolved.filter((item) => !retired.has(item)),
    concepts: previous.concepts.filter((item) => !retired.has(item)),
  };
  const merged = {
    ...value,
    topics: [...value.topics],
    people: [...value.people],
    botExperiences: [...value.botExperiences],
  };
  for (const [key, limit] of [
    ["unresolved", 8],
    ["concepts", 6],
  ] as const) {
    const additions = [...new Set(value[key])].filter(
      (item) => !kept[key].includes(item) && !retired.has(item),
    );
    merged[key] = [...kept[key], ...additions.slice(0, Math.max(0, limit - kept[key].length))];
  }
  const budget = Math.max(
    6000,
    renderCompaction({ ...value, topics: [], people: [], botExperiences: [], ...kept }).length,
  );
  let summary = renderCompaction(merged);
  for (const key of ["topics", "people", "botExperiences", "unresolved", "concepts"] as const) {
    const floor = key === "unresolved" || key === "concepts" ? kept[key].length : 0;
    while (summary.length > budget && merged[key].length > floor) {
      merged[key].pop();
      summary = renderCompaction(merged);
    }
  }
  return summary;
}

export function renderCompaction(value: z.infer<typeof compactionOutputSchema>): string {
  return [
    "# 群聊长期摘要",
    ...(
      [
        ["当前活跃话题", value.topics],
        ["群友相关事实", value.people],
        ["机器人自身经历", value.botExperiences],
        ["未解决/待跟进", value.unresolved],
        ["相关概念", value.concepts],
      ] as const
    ).flatMap(([heading, lines]) => [`\n## ${heading}`, ...lines.map((line) => `- ${line}`)]),
  ].join("\n");
}
