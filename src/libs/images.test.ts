import assert from "node:assert/strict";
import test from "node:test";
import { createCanvas } from "@napi-rs/canvas";
import { prepareImage, sendImages } from "./images.js";
import { IMAGE_MAX_BYTES } from "./image-limits.js";

const png = () => createCanvas(32, 32).toBuffer("image/png");

test("image validation uses real headers and bounds format, dimensions and bytes", () => {
  assert.equal(prepareImage(png(), "猫").filename, "image.png");
  assert.throws(() => prepareImage(Buffer.from("<svg/>")));
  assert.throws(() => prepareImage(Buffer.alloc(IMAGE_MAX_BYTES + 1)), /10 MiB/);
  assert.throws(() => prepareImage(createCanvas(1000, 1).toBuffer("image/png")), /尺寸/);
  assert.equal(prepareImage(png(), "字".repeat(2000)).caption?.length, 1024);
});

test("single photo and mixed albums upload bytes, never paths or URLs", async () => {
  const calls: unknown[][] = [];
  const api = {
    sendPhoto: async (...args: unknown[]) => {
      calls.push(args);
      return { message_id: 1 };
    },
    sendMediaGroup: async (...args: unknown[]) => {
      calls.push(args);
      return [{ message_id: 2 }, { message_id: 3 }];
    },
  } as unknown as Parameters<typeof sendImages>[0];
  assert.deepEqual(await sendImages(api, 42, [prepareImage(png())]), [1]);
  assert.equal(calls[0]?.[0], 42);
  assert.equal(typeof calls[0]?.[1], "object");
  assert.deepEqual(
    await sendImages(api, 42, [prepareImage(png(), "第一张"), prepareImage(png(), "第二张")]),
    [2, 3],
  );
  const album = calls[1]?.[1] as { type: string; caption: string; media: unknown }[];
  assert.equal(album[0]?.type, "photo");
  assert.equal(album[1]?.caption, "第二张");
  assert.equal(typeof album[0]?.media, "object");
  await assert.rejects(sendImages(api, 42, []), /数量/);
  await assert.rejects(
    sendImages(
      api,
      42,
      Array.from({ length: 11 }, () => prepareImage(png())),
    ),
  );
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(sendImages(api, 42, [prepareImage(png())], controller.signal));
  assert.equal(calls.length, 2);
});

test("Telegram failure propagates without retrying an album as individual photos", async () => {
  let calls = 0;
  const api = {
    sendMediaGroup: async () => {
      calls++;
      throw new Error("telegram unavailable");
    },
  } as unknown as Parameters<typeof sendImages>[0];
  await assert.rejects(
    sendImages(api, 42, [prepareImage(png()), prepareImage(png())]),
    /unavailable/,
  );
  assert.equal(calls, 1);
});
