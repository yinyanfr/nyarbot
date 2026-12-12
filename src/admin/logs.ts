import { z } from "zod/v4";

function redact(value: string): string {
  let text = value;
  for (const [name, secret] of Object.entries(process.env)) {
    if (secret && secret.length >= 6 && /TOKEN|SECRET|PASSWORD|PASSPHRASE|API_KEY/u.test(name))
      text = text.replaceAll(secret, "[REDACTED]");
  }
  return text
    .replace(/https?:\/\/\S+/gu, "[URL]")
    .replace(/\b\d{5,}:[\w-]+\b/gu, "[TOKEN]")
    .replace(/(?:Bearer|token|password|secret|api[_-]?key)\s*[:= ]\s*\S+/giu, "[REDACTED]");
}

const safeText = z.string().max(300).transform(redact);
const evidenceIds = z.array(z.string().max(80).transform(redact)).max(16);
// Only known diagnostics may expose structured fields. Unknown keys are stripped.
const voiceSkip = z.object({
  reason: z.enum([
    "disabled",
    "no_intent",
    "busy",
    "preview_cooldown",
    "supplement_cooldown",
    "invalid_intent",
    "missing_text",
  ]),
  requested: z.boolean(),
});
const voiceFailure = z.object({ stage: z.enum(["synthesis", "delivery"]) });
const compactionDetails = z.object({
  oldCursorTs: z.number(),
  newCursorTs: z.number(),
  attempted: z.number().int().nonnegative().optional(),
  accepted: z.number().int().nonnegative().optional(),
  rejected: z
    .array(
      z.object({
        draftIndex: z.number().int().positive(),
        kind: z.enum(["event", "concept"]),
        title: safeText,
        id: safeText.nullable(),
        version: z.number().int().positive().nullable(),
        evidenceEventIds: evidenceIds,
        reason: safeText,
      }),
    )
    .max(6)
    .optional(),
  reason: safeText.optional(),
  validationReason: safeText.optional(),
  evidenceEventIds: evidenceIds.optional(),
});
const records: {
  seq: number;
  time: number;
  level: number;
  message: string;
  details?: z.infer<typeof compactionDetails | typeof voiceSkip | typeof voiceFailure>;
}[] = [];
let seq = 0;

/** Omit arbitrary payloads, stack traces and chat data; allow bounded, redacted diagnostics. */
export function adminLogStream() {
  return {
    write(chunk: string) {
      try {
        const entry = JSON.parse(chunk) as { time: number; level: number; msg?: string };
        if (!Number.isFinite(entry.time) || !Number.isFinite(entry.level)) return;
        const diagnostic =
          entry.msg === "compaction knowledge update rejected by validation or budget" ||
          entry.msg === "compaction retirement rejected; summary and cursor preserved"
            ? compactionDetails.safeParse(entry)
            : entry.msg === "voice: skipped"
              ? voiceSkip.safeParse(entry)
              : entry.msg === "voice: failed"
                ? voiceFailure.safeParse(entry)
                : undefined;
        records.push({
          seq: ++seq,
          time: entry.time,
          level: entry.level,
          message: redact(String(entry.msg ?? "")).slice(0, 300),
          ...(diagnostic?.success ? { details: diagnostic.data } : {}),
        });
        if (records.length > 300) records.shift();
      } catch {
        // Logging must never break the bot.
      }
    },
  };
}

export function getAdminLogs(after = 0) {
  return records.filter((entry) => entry.seq > after).slice(-100);
}
