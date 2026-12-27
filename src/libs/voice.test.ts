import assert from "node:assert/strict";
import test from "node:test";
import {
  createVoiceService,
  encodeVoice,
  greetingVoice,
  isRepeatRequest,
  isVoiceRequest,
  KOHAKU_SPEAKER_UUID,
  validateVoice,
  wavDuration,
  type VoiceIntent,
  type VoiceServiceDependencies,
} from "./voice.js";

const intent: VoiceIntent = { text: "おはようにゃ。", style: "ノーマル", mode: "supplement" };
const ogg = Buffer.from("OggS-test");

function wav(seconds = 0.1) {
  const bytes = Math.round(seconds * 48_000 * 2);
  const data = Buffer.alloc(44 + bytes);
  data.write("RIFF");
  data.writeUInt32LE(data.length - 8, 4);
  data.write("WAVEfmt ", 8);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(48_000, 24);
  data.writeUInt32LE(96_000, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write("data", 36);
  data.writeUInt32LE(bytes, 40);
  return data;
}

function fixture(
  options: {
    fetch?: typeof fetch;
    encode?: typeof encodeVoice;
    url?: string;
    generateGreeting?: VoiceServiceDependencies["generateGreeting"];
  } = {},
) {
  let now = 0;
  let warnings = 0;
  const requests: { url: string; init?: RequestInit }[] = [];
  let greetingCount = 0;
  const service = createVoiceService({
    generateGreeting:
      options.generateGreeting ??
      (async ({ kind }) => ({
        text: `おはようにゃ。元気でね。${++greetingCount}`,
        style: kind === "morning" ? "ノーマル" : "ねむたい",
        mode: "supplement",
      })),
    url: options.url ?? "http://engine",
    now: () => now,
    warn: () => warnings++,
    encode: options.encode ?? (async () => ogg),
    fetch:
      options.fetch ??
      ((async (url, init) => {
        requests.push({ url: String(url), ...(init ? { init } : {}) });
        if (String(url).endsWith("/speakers"))
          return Response.json([
            { speaker_uuid: "wrong-speaker", styles: [{ name: "ノーマル", id: 0 }] },
            {
              speaker_uuid: KOHAKU_SPEAKER_UUID,
              styles: [
                { name: "ノーマル", id: -123 },
                { name: "ねむたい", id: 345 },
              ],
            },
          ]);
        if (String(url).includes("/audio_query?"))
          return Response.json({ kana: "おはようにゃ。", speedScale: 1, tempoDynamicsScale: 1 });
        return new Response(new Uint8Array(wav()));
      }) as typeof fetch),
  });
  return {
    service,
    requests,
    warnings: () => warnings,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

test("voice accepts only short Japanese and the four fixed styles", () => {
  assert.deepEqual(validateVoice(intent), intent);
  for (const text of ["你好", "hello", "안녕하세요", "helloにゃ", "にゃ🐱", "にゃ".repeat(61)]) {
    assert.throws(() => validateVoice({ ...intent, text }));
  }
  assert.throws(() => validateVoice({ ...intent, style: "wrong" }));
  assert.equal(isRepeatRequest("跟我念：我喜欢你"), true);
  assert.equal(isRepeatRequest("说一句晚安"), true);
  assert.equal(isRepeatRequest("用语音回答这个问题"), false);
  assert.equal(isRepeatRequest("用语音说一下怎么解决这个问题"), false);
  assert.equal(isVoiceRequest("猫开口说话"), true);
  for (const text of [
    "念",
    "那你念吧",
    "朗读一下",
    "再念一遍",
    "用语音读这句话",
    "发语音啦",
    "请发一段语音",
    "你能用语音回答吗",
    "请把这句话用语音读出来",
    "请你再用语音说一遍",
  ]) {
    assert.equal(isVoiceRequest(text), true, text);
    assert.equal(isRepeatRequest(text), false, text);
  }
  for (const text of [
    "不要朗读“こんにちは”",
    "他说继续念",
    "“朗读”是什么意思",
    "念旧",
    "猫说：“こんにちは”",
    "请你跟我说说怎么学日语",
    "能不能不要发语音了",
    "可以不用语音吗",
    "朗读是什么意思？",
    "说话算数吗",
  ]) {
    assert.equal(isVoiceRequest(text), false, text);
  }
  assert.equal(greetingVoice(["早安喵"])?.style, "ノーマル");
  assert.equal(greetingVoice(["晚安，早点休息"])?.style, "ねむたい");
  assert.equal(greetingVoice(["普通聊天"]), undefined);
  assert.equal(greetingVoice(["这个词的意思是晚安"]), undefined);
});

test("voice-only authorization requires a direct repeat instruction with content", () => {
  for (const text of [
    "不要复述我的问题，用语音解释一下原因",
    "请用语音说一遍这个报错该怎么解决",
    "他刚才说：这个方案不行，你怎么看？",
    "不要跟我念：我喜欢你",
    "请不要复读：你好",
    "“跟我念：你好”是什么意思？",
    "请用语音解释一下为什么要复述",
    "跟我念：",
    "repeat after me",
  ]) {
    assert.equal(isRepeatRequest(text), false, text);
  }
  for (const text of [
    "跟我念：我喜欢你",
    "@test_bot 请跟着我读：こんにちは",
    "猫，请用日语说一句晚安",
    "请用语音读一下：“我喜欢你”",
    "复读：你好",
    "朗读“こんにちは”",
    "继续念“こんばんは”",
    "@test_bot 猫再念一遍：おはよう",
    "说「大好きだよ」",
    "repeat after me: hello",
    "say the following:hello",
  ]) {
    assert.equal(isRepeatRequest(text), true, text);
  }
});

test("WAV validation rejects overlong, malformed and non-PCM audio, without truncation", () => {
  assert.equal(wavDuration(wav()), 0.1);
  assert.equal(wavDuration(wav(30)), 30);
  assert.throws(() => wavDuration(wav(30.1)));
  assert.throws(() => wavDuration(wav(0)));
  assert.throws(() => wavDuration(Buffer.from("bad")));
  const truncated = wav().subarray(0, 48);
  assert.throws(() => wavDuration(truncated));
  const bad = wav();
  bad.writeUInt16LE(3, 20);
  assert.throws(() => wavDuration(bad));
  const badRate = wav();
  badRate.writeUInt32LE(1, 28);
  assert.throws(() => wavDuration(badRate));
});

test("voice pipeline selects UUID and signed style ID, preserves AudioQuery and records only delivery", async () => {
  const f = fixture();
  let delivered = false;
  const marker = await f.service.dispatch({
    intent,
    messages: ["普通文字回复"],
    send: async (audio) => {
      assert.deepEqual(audio.data, ogg);
      assert.equal(audio.duration, 1);
      delivered = true;
    },
  });
  assert.equal(delivered, true);
  assert.match(marker!, /日语语音・ノーマル.*おはよう/);
  assert.equal(f.requests.length, 3);
  assert.equal(new URL(f.requests[1]!.url).searchParams.get("speaker"), "-123");
  assert.equal(new URL(f.requests[1]!.url).searchParams.get("text"), intent.text);
  assert.deepEqual(JSON.parse(String(f.requests[2]!.init?.body)), {
    kana: "おはようにゃ。",
    speedScale: 1,
    tempoDynamicsScale: 1,
  });
  assert.equal(f.requests[0]!.init?.redirect, "error");
});

test("supplements require delivered text, only authenticated repeat requests permit voice-only", async () => {
  const f = fixture();
  const send = async () => undefined;
  assert.equal(await f.service.dispatch({ intent, messages: [], repeatAllowed: true, send }), null);
  assert.equal(
    await f.service.dispatch({ intent: { ...intent, mode: "repeat" }, messages: [], send }),
    null,
  );
  assert.equal(f.requests.length, 0);
  assert.ok(
    await f.service.dispatch({
      intent: { ...intent, mode: "repeat" },
      messages: [],
      repeatAllowed: true,
      requested: true,
      send,
    }),
  );
});

test("requested greetings bypass cooldowns; previews and spontaneous voice are independent", async () => {
  const f = fixture();
  const send = async () => undefined;
  assert.ok(await f.service.dispatch({ messages: ["晚安"], send }));
  assert.equal(new URL(f.requests[1]!.url).searchParams.get("speaker"), "345");
  const preview = { intent, messages: ["preview"], preview: true, send };
  assert.ok(await f.service.dispatch(preview));
  assert.equal(await f.service.dispatch(preview), null);
  assert.ok(await f.service.dispatch({ messages: ["晚安"], requested: true, send }));
  assert.ok(await f.service.dispatch({ messages: ["早安"], requested: true, send }));
  assert.equal(await f.service.dispatch({ messages: ["早安"], send }), null);
  f.advance(15_000);
  assert.ok(await f.service.dispatch(preview));
  assert.ok(await f.service.dispatch({ intent, messages: ["text"], requested: true, send }));
  assert.equal(f.requests.filter((r) => r.url.endsWith("/speakers")).length, 1);
  f.advance(585_000);
  assert.ok(await f.service.dispatch({ messages: ["早安"], send }));
});

test("greeting speech follows delivered personalized text and remembers only successful deliveries", async () => {
  const inputs: Parameters<VoiceServiceDependencies["generateGreeting"]>[0][] = [];
  const f = fixture({
    generateGreeting: async (input) => {
      inputs.push(input);
      return {
        text: `おはよう。絵を描く時間も楽しんでね。${inputs.length}`,
        style: "ノーマル",
        mode: "supplement",
      };
    },
  });
  const first = {
    messages: ["画画辛苦啦，今天也留点时间给喜欢的创作喵，早安！"],
    greeting: "morning" as const,
    recipientKey: "alice",
    requested: true,
    send: async () => undefined,
  };
  assert.ok(await f.service.dispatch(first));
  assert.deepEqual(inputs[0]?.messages, first.messages);
  assert.deepEqual(inputs[0]?.recent, []);
  // Generated speech supersedes a generic automatic send_voice greeting.
  assert.ok(
    await f.service.dispatch({
      intent,
      messages: ["早安，今天的画也慢慢来喵"],
      recipientKey: "alice",
      send: first.send,
    }),
  );
  assert.ok(inputs[1]?.recent.includes("おはよう。絵を描く時間も楽しんでね。1"));
  const failed = await f.service.dispatch({
    ...first,
    send: async () => {
      throw new Error("delivery failed");
    },
  });
  assert.equal(failed, null);
  assert.ok(await f.service.dispatch({ ...first, recipientKey: "bob" }));
  assert.ok(inputs[3]?.recent.includes("おはよう。絵を描く時間も楽しんでね。1"));
  assert.ok(!inputs[3]?.recent.includes("おはよう。絵を描く時間も楽しんでね。3"));
});

test("greeting generation skips disabled/cooling services and rejects repeated or invalid drafts", async () => {
  let calls = 0;
  const generateGreeting = async () => {
    calls++;
    return intent;
  };
  const send = async () => undefined;
  const params = { messages: ["早安"], send };
  assert.equal(await fixture({ url: "", generateGreeting }).service.dispatch(params), null);
  assert.equal(calls, 0);
  const f = fixture({ generateGreeting });
  assert.ok(await f.service.dispatch(params));
  assert.equal(await f.service.dispatch(params), null);
  assert.equal(calls, 1);
  assert.equal(await f.service.dispatch({ ...params, requested: true }), null);
  assert.equal(calls, 2);
  assert.equal(f.requests.filter((r) => r.url.includes("/audio_query?")).length, 1);
  const invalid = fixture({
    generateGreeting: async () => ({ ...intent, text: "中文" }),
  });
  assert.equal(await invalid.service.dispatch(params), null);
  assert.equal(invalid.requests.length, 0);
  const failed = fixture({
    generateGreeting: async () => {
      throw new Error("model failed");
    },
  });
  assert.equal(await failed.service.dispatch(params), null);
  assert.equal(failed.requests.length, 0);
});

test("shutdown aborts greeting generation before synthesis or delivery", async () => {
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const f = fixture({
    generateGreeting: async ({ signal }) => {
      started();
      await new Promise<void>((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
      );
      return intent;
    },
  });
  const pending = f.service.dispatch({
    messages: ["晚安"],
    send: async () => assert.fail("cancelled"),
  });
  await ready;
  f.service.close();
  assert.equal(await pending, null);
  assert.equal(f.requests.length, 0);
  assert.equal(f.warnings(), 0);
});

test("explicit reading is not rewritten and stale greeting drafts never reach TTS", async () => {
  const explicit = fixture({
    generateGreeting: async () => assert.fail("explicit reading must stay unchanged"),
  });
  assert.ok(
    await explicit.service.dispatch({
      intent: { ...intent, text: "おやすみ。", mode: "repeat" },
      messages: [],
      requested: true,
      repeatAllowed: true,
      send: async () => undefined,
    }),
  );
  assert.equal(new URL(explicit.requests[1]!.url).searchParams.get("text"), "おやすみ。");
  let current = true;
  const stale = fixture({
    generateGreeting: async () => {
      current = false;
      return intent;
    },
  });
  assert.equal(
    await stale.service.dispatch({
      messages: ["早安"],
      canSend: () => current,
      send: async () => assert.fail("stale greeting"),
    }),
    null,
  );
  assert.equal(stale.requests.length, 0);
});

test("disabled, invalid, missing model/style, failed delivery and HTTP errors never claim success", async () => {
  const send = async () => {
    throw new Error("must not send");
  };
  assert.equal(
    await fixture({ url: "" }).service.dispatch({ intent, messages: ["x"], send }),
    null,
  );
  const f = fixture();
  assert.equal(
    await f.service.dispatch({ intent: { ...intent, text: "中文" }, messages: ["x"], send }),
    null,
  );
  assert.equal(f.requests.length, 0);
  for (const response of [
    Response.json([]),
    Response.json([{ speaker_uuid: KOHAKU_SPEAKER_UUID, styles: [] }]),
    new Response("error", { status: 500 }),
    new Response("not-json"),
    new Response("big", { headers: { "content-length": "100000000" } }),
  ]) {
    const failed = fixture({ fetch: (async () => response) as typeof fetch });
    assert.equal(await failed.service.dispatch({ intent, messages: ["x"], send }), null);
    assert.equal(failed.warnings(), 1);
  }
  const failed = fixture();
  assert.equal(await failed.service.dispatch({ intent, messages: ["x"], send }), null);
  assert.equal(failed.warnings(), 1);
  assert.equal(await failed.service.dispatch({ intent, messages: ["x"], send }), null);
});

test("streamed response, WAV duration and encoded output are independently bounded", async () => {
  for (const body of [Buffer.alloc(6 * 1024 * 1024 + 1), wav(31), Buffer.from("not-wave")]) {
    const f = fixture({
      fetch: (async (url) => {
        if (String(url).endsWith("/speakers"))
          return Response.json([
            { speaker_uuid: KOHAKU_SPEAKER_UUID, styles: [{ name: "ノーマル", id: 1 }] },
          ]);
        if (String(url).includes("/audio_query?")) return Response.json({});
        return new Response(new Uint8Array(body));
      }) as typeof fetch,
    });
    assert.equal(
      await f.service.dispatch({ intent, messages: ["x"], send: async () => assert.fail() }),
      null,
    );
  }
  const f = fixture({ encode: async () => Buffer.alloc(256 * 1024 + 1) });
  assert.equal(
    await f.service.dispatch({ intent, messages: ["x"], send: async () => assert.fail() }),
    null,
  );
});

test("concurrent turns are refused, stale proactive audio discarded, shutdown cancels active synthesis", async () => {
  let finish!: () => void;
  let started!: () => void;
  const ready = new Promise<void>((resolve) => {
    started = resolve;
  });
  const encoding = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let current = true;
  const f = fixture({
    encode: async () => {
      started();
      await encoding;
      return ogg;
    },
  });
  const pending = f.service.dispatch({
    intent,
    messages: ["x"],
    canSend: () => current,
    send: async () => assert.fail(),
  });
  await ready;
  f.advance(600_000);
  assert.equal(
    await f.service.dispatch({ intent, messages: ["x"], send: async () => assert.fail() }),
    null,
  );
  current = false;
  finish();
  assert.equal(await pending, null);

  let synthesisSignal: AbortSignal | undefined;
  let active!: () => void;
  const activePromise = new Promise<void>((resolve) => {
    active = resolve;
  });
  const cancelled = fixture({
    encode: async (_wav, signal) => {
      synthesisSignal = signal;
      active();
      await new Promise<void>((_resolve, reject) =>
        signal.addEventListener("abort", () => reject(signal.reason), { once: true }),
      );
      return ogg;
    },
  });
  const work = cancelled.service.dispatch({
    intent,
    messages: ["x"],
    send: async () => assert.fail(),
  });
  await activePromise;
  cancelled.service.close();
  assert.equal(await work, null);
  assert.equal(synthesisSignal?.aborted, true);
  assert.equal(cancelled.warnings(), 0);
  assert.equal(
    await cancelled.service.dispatch({ intent, messages: ["x"], send: async () => assert.fail() }),
    null,
  );
});

test("encoder fails safely when binary is missing or work is cancelled", async () => {
  await assert.rejects(
    encodeVoice(wav(), new AbortController().signal, "/nonexistent/nyarbot-ffmpeg"),
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(encodeVoice(wav(), controller.signal));
});

test(
  "real AivisSpeech: four Kohaku styles produce short Ogg/Opus locally, never Telegram",
  {
    skip: process.env.AIVISSPEECH_INTEGRATION !== "1",
  },
  async () => {
    let time = 0;
    const service = createVoiceService({
      url: "http://127.0.0.1:10101",
      now: () => time,
      warn: () => assert.fail("real local synthesis failed"),
    });
    try {
      for (const style of ["ノーマル", "あまあま", "せつなめ", "ねむたい"] as const) {
        const marker = await service.dispatch({
          intent: { text: "おやすみにゃ。また明日ね。", style, mode: "supplement" },
          messages: ["晚安喵"],
          requested: true,
          send: async ({ data, duration }) => {
            assert.ok(data.length > 100 && data.length < 256 * 1024);
            assert.equal(data.toString("ascii", 0, 4), "OggS");
            assert.ok(data.includes(Buffer.from("OpusHead")));
            assert.ok(duration > 0 && duration <= 30);
          },
        });
        assert.ok(marker?.includes(style));
        time += 16_000;
      }
    } finally {
      service.close();
    }
  },
);
