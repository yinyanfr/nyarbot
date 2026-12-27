import { spawn } from "node:child_process";
import { z } from "zod/v4";
import config from "../configs/env.js";
import { logger } from "./logger.js";

export const KOHAKU_SPEAKER_UUID = "5680ac39-43c9-487a-bc3e-018c0d29cc38";
export const voiceSchema = z.object({
  text: z.string().trim().min(1).max(120),
  style: z.enum(["ノーマル", "あまあま", "せつなめ", "ねむたい"]),
  mode: z.enum(["supplement", "repeat"]),
});
export type VoiceIntent = z.infer<typeof voiceSchema>;
export interface VoiceAudio {
  data: Buffer;
  duration: number;
}

export function validateVoice(input: unknown): VoiceIntent {
  const intent = voiceSchema.parse(input);
  // Kanji alone cannot distinguish Chinese from Japanese. Require kana, and
  // ask the model to translate/transliterate other languages before this tool.
  if (
    !/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(intent.text) ||
    /[^\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\p{N}\p{P}\p{Z}\sー〜～]/u.test(
      intent.text,
    )
  ) {
    throw new Error("语音只接受日语台词；请先翻译为日语，外文名字改用片假名");
  }
  return intent;
}

function normalizeRequest(text: string): string {
  return text
    .trim()
    .replace(/^@\w+\s+/u, "")
    .replace(/^(?:猫猫?|喵)(?:[，,：:\s]+|(?!(?:说|讲|表示)[：:“「『"]))/u, "")
    .replace(/^(?:那你|请你?|麻烦你?|帮我|给我|是让你)\s*/u, "")
    .replace(/^(?:(?:用日语|用语音|继续|再)\s*){1,3}/u, "");
}

/** Only current, program-supplied user text can enable the voice-only exception. */
export function isRepeatRequest(text: string): boolean {
  const request = normalizeRequest(text);
  return (
    /^(?:跟我|跟着我)(?:念|读)\s*[：:]?\s*[^\s：:][\s\S]*$/u.test(request) ||
    /^(?:(?:跟我|跟着我)说|(?:鹦鹉)?学舌|复读|复述|重复一遍|(?:朗读|念|读|说)(?:一下|一句|一声|一遍|出这句)?)\s*(?:[：:]\s*\S[\s\S]*|[“「『"][\s\S]+[”」』"][吧呀啊喵。！!]*)\s*$/u.test(
      request,
    ) ||
    /^说(?:一句|一声)\s*(?:早安|早上好|晚安|おはよう|おやすみ)[呀啊喵哦吧~～。！!]*$/u.test(
      request,
    ) ||
    /^(?:repeat after me|say the following)(?:\s*[:：]\s*|\s+)\S[\s\S]*$/iu.test(request)
  );
}

export function declinesVoice(text: string): boolean {
  return /(?:不要|不用|别再?|不许|禁止|请勿|不想听|不需要|不发)(?:再|给我|发|用|听|说|来|一条|一段|个|的|你|\s){0,6}(?:语音|朗读|跟读|复读|念|开口|出声|说话)/u.test(
    text,
  );
}

export function isVoiceRequest(text: string): boolean {
  if (isRepeatRequest(text)) return true;
  const request = normalizeRequest(text);
  if (
    declinesVoice(text) ||
    /^(?:别|不要|不用|不许|禁止|请勿|他[说让]|她[说让]|[“「『"])/u.test(request)
  )
    return false;
  if (/^(?:朗读|说话|开口|念)(?:是什么|的意思|怎么写|算数|算话)/u.test(request)) return false;
  return (
    /^(?:朗读|念(?!旧|头|书|经|念不忘)|读(?:一下|一遍|出来|这句|这段)|(?:发|来|回)(?:一?[个条段句])?语音|开口|出声|说话|speak\b|voice\b)/iu.test(
      request,
    ) ||
    /^(?:@\w+\s*)?(?:猫猫?|喵)?[，,：:\s]*(?:请你?|麻烦你?|帮我|给我|那你|是让你|你能否?|你可以)?\s*(?:再|继续)?(?:把[^。！？\n]{1,60})?用语音/u.test(
      text.trim(),
    ) ||
    /^(?:你能|你?能不能|你?能否|你?可以|来|想听|让我听).{0,12}(?:语音|声音|朗读|念一遍)|^(?:怎么|为什么)没发语音|^(?:前|后)半句(?:都|还)?没念/u.test(
      request,
    )
  );
}

export type GreetingKind = "morning" | "night";
export interface GreetingVoiceInput {
  kind: GreetingKind;
  messages: string[];
  recent: string[];
  signal: AbortSignal;
}

export function greetingVoice(
  messages: string[],
): { kind: GreetingKind; style: VoiceIntent["style"] } | undefined {
  const text = messages.join("\n");
  if (/^(?:[^\n]{1,20}[，,：:]\s*)?(?:晚安|おやすみ)/mu.test(text))
    return { kind: "night", style: "ねむたい" };
  if (/^(?:[^\n]{1,20}[，,：:]\s*)?(?:早安|早上好|おはよう)/mu.test(text))
    return {
      kind: "morning",
      style: "ノーマル",
    };
  return undefined;
}

const speakersSchema = z.array(
  z.object({
    speaker_uuid: z.string(),
    styles: z.array(z.object({ name: z.string(), id: z.number().int() })),
  }),
);
const MAX_WAV_BYTES = 6 * 1024 * 1024;
const MAX_OGG_BYTES = 256 * 1024;

async function boundedBody(response: Response, max: number, signal: AbortSignal): Promise<Buffer> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("语音引擎请求失败");
  }
  const size = Number(response.headers.get("content-length"));
  if (size > max) {
    await response.body?.cancel();
    throw new Error("语音引擎响应过大");
  }
  if (!response.body) throw new Error("语音引擎响应为空");
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > max) throw new Error("语音引擎响应过大");
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/** Check duration before encoding; never silently truncate an overlong utterance. */
export function wavDuration(wav: Buffer): number {
  if (
    wav.length < 44 ||
    wav.toString("ascii", 0, 4) !== "RIFF" ||
    wav.toString("ascii", 8, 12) !== "WAVE" ||
    wav.readUInt32LE(4) + 8 !== wav.length
  )
    throw new Error("无效 WAV");
  let rate = 0;
  let bytes = 0;
  for (let offset = 12; offset + 8 <= wav.length; ) {
    const kind = wav.toString("ascii", offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const start = offset + 8;
    if (start + size > wav.length) throw new Error("无效 WAV");
    if (kind === "fmt ") {
      if (size < 16 || wav.readUInt16LE(start) !== 1) throw new Error("需要 PCM WAV");
      const channels = wav.readUInt16LE(start + 2);
      const sampleRate = wav.readUInt32LE(start + 4);
      const bits = wav.readUInt16LE(start + 14);
      rate = wav.readUInt32LE(start + 8);
      if (
        channels < 1 ||
        channels > 2 ||
        sampleRate < 8000 ||
        sampleRate > 96000 ||
        bits !== 16 ||
        rate !== sampleRate * channels * 2 ||
        wav.readUInt16LE(start + 12) !== channels * 2
      )
        throw new Error("不支持的 WAV");
    }
    if (kind === "data") bytes += size;
    offset = start + size + (size % 2);
  }
  const seconds = bytes / rate;
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 30)
    throw new Error("语音须在 30 秒内");
  return seconds;
}

export async function encodeVoice(
  wav: Buffer,
  signal: AbortSignal,
  binary = config.voiceFfmpegPath,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      binary,
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-threads",
        "1",
        "-protocol_whitelist",
        "pipe",
        "-f",
        "wav",
        "-i",
        "pipe:0",
        "-map_metadata",
        "-1",
        "-vn",
        "-ac",
        "1",
        "-ar",
        "48000",
        "-c:a",
        "libopus",
        "-b:a",
        "24000",
        "-f",
        "ogg",
        "pipe:1",
      ],
      {
        stdio: ["pipe", "pipe", "pipe"],
        signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
      },
    );
    const chunks: Buffer[] = [];
    let size = 0;
    let overflow = false;
    child.stdout.on("data", (data: Buffer) => {
      size += data.length;
      if (size > MAX_OGG_BYTES) {
        overflow = true;
        child.kill("SIGKILL");
      } else chunks.push(data);
    });
    // Drain without retaining stderr (which can include synthesis input).
    child.stderr.resume();
    child.on("error", () => reject(new Error("语音编码器不可用或已取消")));
    child.stdin.on("error", () => undefined);
    child.on("close", (code) => {
      const data = Buffer.concat(chunks);
      if (code !== 0 || overflow || data.toString("ascii", 0, 4) !== "OggS")
        reject(new Error("语音编码失败"));
      else resolve(data);
    });
    child.stdin.end(wav);
  });
}

export interface VoiceServiceDependencies {
  generateGreeting: (input: GreetingVoiceInput) => Promise<VoiceIntent>;
  url: string;
  fetch: typeof fetch;
  encode: (wav: Buffer, signal: AbortSignal) => Promise<Buffer>;
  now: () => number;
  warn: (stage: "synthesis" | "delivery") => void;
}

export function createVoiceService(overrides: Partial<VoiceServiceDependencies> = {}) {
  const deps: VoiceServiceDependencies = {
    generateGreeting: async (input) => {
      const { generateGreetingVoice } = await import("./ai.js");
      return generateGreetingVoice(input);
    },
    url: config.aivisSpeechUrl,
    fetch: globalThis.fetch,
    encode: encodeVoice,
    now: Date.now,
    warn: (stage) => logger.warn({ stage }, "voice: failed"),
    ...overrides,
  };
  const shutdown = new AbortController();
  let busy = false;
  let lastPreview = -Infinity;
  let lastSupplement = -Infinity;
  let styles: z.infer<typeof speakersSchema>[number]["styles"] | undefined;
  const greetingHistory = new Map<string, string[]>();
  const recentGreetings: string[] = [];

  async function synthesize(intent: VoiceIntent, signal: AbortSignal): Promise<VoiceAudio> {
    const request = async (path: string, max: number, init?: RequestInit) => {
      const response = await deps.fetch(`${deps.url}${path}`, {
        ...init,
        signal,
        redirect: "error",
      });
      return boundedBody(response, max, signal);
    };
    if (!styles) {
      const speakers = speakersSchema.parse(
        JSON.parse((await request("/speakers", 256_000)).toString()),
      );
      styles = speakers.find((speaker) => speaker.speaker_uuid === KOHAKU_SPEAKER_UUID)?.styles;
    }
    const style = styles?.find((entry) => entry.name === intent.style);
    if (!style) throw new Error("コハク或指定风格未安装");
    const params = new URLSearchParams({ speaker: String(style.id), text: intent.text });
    const query = JSON.parse(
      (await request(`/audio_query?${params}`, 512_000, { method: "POST" })).toString(),
    ) as Record<string, unknown>;
    const wav = await request(`/synthesis?speaker=${style.id}`, MAX_WAV_BYTES, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(query),
    });
    const duration = wavDuration(wav);
    const data = await deps.encode(wav, signal);
    if (data.length > MAX_OGG_BYTES || data.toString("ascii", 0, 4) !== "OggS")
      throw new Error("无效语音");
    signal.throwIfAborted();
    return { data, duration: Math.ceil(duration) };
  }

  return {
    close() {
      shutdown.abort();
    },
    async dispatch(params: {
      intent?: VoiceIntent;
      greeting?: GreetingKind;
      recipientKey?: string;
      messages: string[];
      repeatAllowed?: boolean;
      requested?: boolean;
      preview?: boolean;
      onFailure?: (stage: "synthesis" | "delivery") => void;
      signal?: AbortSignal;
      canSend?: () => boolean;
      send: (audio: VoiceAudio, signal: AbortSignal) => Promise<void>;
    }): Promise<string | null> {
      const skip = (reason: string) => {
        logger.info({ reason, requested: !!params.requested }, "voice: skipped");
        return null;
      };
      if (shutdown.signal.aborted || params.signal?.aborted) return null;
      if (!deps.url) return params.requested ? skip("disabled") : null;
      const greeting = params.greeting ?? greetingVoice(params.messages)?.kind;
      const dynamicGreeting =
        greeting !== undefined &&
        !params.preview &&
        params.intent?.mode !== "repeat" &&
        (!params.intent || !params.requested);
      if (!params.intent && !dynamicGreeting) return params.requested ? skip("no_intent") : null;
      const time = deps.now();
      if (busy) return skip("busy");
      if (params.preview && time - lastPreview < 15_000) return skip("preview_cooldown");
      if (!params.preview && !params.requested && time - lastSupplement < 600_000)
        return skip("supplement_cooldown");
      if (!dynamicGreeting) {
        try {
          validateVoice(params.intent);
        } catch {
          return skip("invalid_intent");
        }
      }
      if (!params.messages.length && !(params.intent?.mode === "repeat" && params.repeatAllowed))
        return skip("missing_text");
      if (params.canSend?.() === false) return null;
      busy = true;
      if (params.preview) lastPreview = time;
      else if (!params.requested) lastSupplement = time;
      const signal = AbortSignal.any([
        shutdown.signal,
        AbortSignal.timeout(45_000),
        ...(params.signal ? [params.signal] : []),
      ]);
      let stage: "synthesis" | "delivery" = "synthesis";
      try {
        const historyKey = `${params.recipientKey ?? "group"}:${greeting ?? "other"}`;
        const recent = [
          ...new Set([...(greetingHistory.get(historyKey) ?? []), ...recentGreetings]),
        ];
        const selected = dynamicGreeting
          ? await deps.generateGreeting({
              kind: greeting,
              messages: params.messages,
              recent,
              signal,
            })
          : params.intent;
        const intent = validateVoice(selected);
        if (dynamicGreeting && recent.includes(intent.text)) throw new Error("重复的问候语音");
        signal.throwIfAborted();
        if (params.canSend?.() === false) return null;
        const audio = await synthesize(intent, signal);
        signal.throwIfAborted();
        if (params.canSend?.() === false) return null;
        stage = "delivery";
        await params.send(audio, signal);
        signal.throwIfAborted();
        if (greeting && !params.preview && intent.mode === "supplement") {
          const previous = greetingHistory.get(historyKey) ?? [];
          greetingHistory.delete(historyKey);
          greetingHistory.set(historyKey, [...previous, intent.text].slice(-3));
          if (greetingHistory.size > 128)
            greetingHistory.delete(greetingHistory.keys().next().value!);
          recentGreetings.push(intent.text);
          if (recentGreetings.length > 8) recentGreetings.shift();
        }
        return `[日语语音・${intent.style}] ${intent.text}`;
      } catch {
        styles = undefined;
        if (!shutdown.signal.aborted && !params.signal?.aborted) {
          deps.warn(stage);
          params.onFailure?.(stage);
        }
        return null;
      } finally {
        busy = false;
      }
    },
  };
}

export const voiceService = createVoiceService();
