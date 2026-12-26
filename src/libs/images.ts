import { InputFile, type Api } from "grammy";
import { imageSize } from "image-size";
import { telegramSignal } from "./abort.js";
import { IMAGE_MAX_BYTES, IMAGES_MAX_BYTES, IMAGES_MAX_COUNT } from "./image-limits.js";

export interface OutgoingImage {
  bytes: Buffer;
  filename: string;
  caption?: string;
}

/** Header-only parsing: never decode untrusted pixels in the bot process. */
export function prepareImage(bytes: Buffer, caption?: string): OutgoingImage {
  if (!bytes.length || bytes.length > IMAGE_MAX_BYTES) throw new Error("图片超过 10 MiB 限制");
  const { width, height, type } = imageSize(bytes);
  if (
    !["png", "jpg", "webp"].includes(type ?? "") ||
    !width ||
    !height ||
    width * height > 16_000_000 ||
    width + height > 10_000 ||
    Math.max(width, height) > 20 * Math.min(width, height)
  )
    throw new Error("不支持的图片格式或尺寸");
  return {
    bytes,
    filename: `image.${type}`,
    ...(caption ? { caption: caption.slice(0, 1024) } : {}),
  };
}

/** Upload bytes only: never let Telegram resolve model-supplied paths or URLs. */
export async function sendImages(
  api: Pick<Api, "sendPhoto" | "sendMediaGroup">,
  chatId: number | string,
  images: OutgoingImage[],
  signal?: AbortSignal,
): Promise<number[]> {
  signal?.throwIfAborted();
  if (
    !images.length ||
    images.length > IMAGES_MAX_COUNT ||
    images.reduce((sum, image) => sum + image.bytes.length, 0) > IMAGES_MAX_BYTES
  )
    throw new Error("图片数量或总大小超限");
  const checked = images.map((image) => prepareImage(image.bytes, image.caption));
  if (checked.length === 1) {
    const image = checked[0]!;
    const receipt = await api.sendPhoto(
      chatId,
      new InputFile(image.bytes, image.filename),
      image.caption ? { caption: image.caption } : {},
      telegramSignal(signal),
    );
    return [receipt.message_id];
  }
  const receipts = await api.sendMediaGroup(
    chatId,
    checked.map((image) => ({
      type: "photo" as const,
      media: new InputFile(image.bytes, image.filename),
      ...(image.caption ? { caption: image.caption } : {}),
    })),
    {},
    telegramSignal(signal),
  );
  return receipts.map((receipt) => receipt.message_id);
}
