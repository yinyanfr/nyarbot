// 只编码内置的无个人资料 1×1 PNG；不是上传解析器，也不调用视觉服务。
export function buildFixtureVisionRequest(question) {
  if (typeof question !== "string" || !question.trim() || question.length > 200) {
    throw new Error("问题无效");
  }
  const image = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
    "base64",
  );
  return {
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: question },
          {
            type: "image_url",
            image_url: { url: `data:image/png;base64,${image.toString("base64")}` },
          },
        ],
      },
    ],
    inputBytes: image.length,
    note: "内置微型图片，只观察消息结构，不能测试 OCR 或场景理解。",
  };
}

// ASR/OCR/字幕都是有损资料；不向 system 提升，也不假定覆盖完整媒体。
export function mediaEvidence({ sourceId, method, text, coverage }) {
  if (
    !["ocr", "asr", "subtitles"].includes(method) ||
    [sourceId, text, coverage].some((value) => typeof value !== "string" || !value.trim()) ||
    sourceId.length > 80 ||
    text.length > 2_000 ||
    coverage.length > 200
  ) {
    throw new Error("媒体资料或覆盖说明无效");
  }
  return {
    role: "user",
    content: JSON.stringify({
      kind: "untrusted_media",
      sourceId,
      method,
      text,
      coverage,
    }),
  };
}

// 只接本地替身。真实 TTS/编码/发送需要各自的 I/O 期限、格式与大小校验。
export async function deliverSpeech(text, { synthesize, encode, send }) {
  if (typeof text !== "string" || !text.trim() || text.length > 200) throw new Error("台词无效");
  let stage = "synthesize";
  try {
    const wav = await synthesize(text);
    stage = "encode";
    const opus = await encode(wav);
    stage = "send";
    const receipt = await send(opus);
    if (typeof receipt?.id !== "string" || !receipt.id.trim()) throw new Error("缺少发送回执");
    return { status: "delivered", receiptId: receipt.id, deliveredText: text };
  } catch {
    // 失败不登记已交付台词；send 阶段失败可能已经被远端接受，不能默认重发。
    return { status: stage === "send" ? "delivery_unknown" : "failed", stage };
  }
}
