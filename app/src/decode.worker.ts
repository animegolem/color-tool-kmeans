// Decodes one picture, once. The browser decodes it, so the pixels analysed are the pixels shown, colour-managed to
// sRGB the same way. Larger pictures are scaled once to LONG_SIDE, the most the palette ever samples.
// Every way this can end answers: decoded, or unreadable with a reason. The shell ends this worker to stop it.
export const LONG_SIDE = 2200;

/**
 * color-core reads encoded images. A 32-bit BMP is the cheapest that keeps transparency: a header, then the pixels.
 * color-core leaves out fully transparent pixels, as 1.x did.
 */
function bmp(
  width: number,
  height: number,
  rgba: Uint8ClampedArray
): Uint8Array {
  const HEAD = 14 + 108; // file header, then a BITMAPV4HEADER, which can say where alpha is
  const out = new Uint8Array(HEAD + width * height * 4);
  const v = new DataView(out.buffer);
  out.set([0x42, 0x4d]);
  v.setUint32(2, out.length, true);
  v.setUint32(10, HEAD, true);
  v.setUint32(14, 108, true);
  v.setInt32(18, width, true);
  v.setInt32(22, -height, true); // top row first
  v.setUint16(26, 1, true);
  v.setUint16(28, 32, true);
  v.setUint32(30, 3, true); // BI_BITFIELDS
  v.setUint32(34, width * height * 4, true);
  v.setUint32(54, 0x00ff0000, true); // red
  v.setUint32(58, 0x0000ff00, true); // green
  v.setUint32(62, 0x000000ff, true); // blue
  v.setUint32(66, 0xff000000, true); // alpha
  v.setUint32(70, 0x73524742, true); // 'sRGB'
  for (let i = 0, to = HEAD; i < rgba.length; i += 4, to += 4) {
    out[to] = rgba[i + 2];
    out[to + 1] = rgba[i + 1];
    out[to + 2] = rgba[i];
    out[to + 3] = rgba[i + 3];
  }
  return out;
}

async function decode(file: Blob) {
  let full: ImageBitmap;
  try {
    full = await createImageBitmap(file);
  } catch {
    return { unreadable: 'not a picture this browser can read' };
  }
  const scale = Math.min(1, LONG_SIDE / Math.max(full.width, full.height));
  const width = Math.max(1, Math.round(full.width * scale));
  const height = Math.max(1, Math.round(full.height * scale));
  const bitmap =
    scale < 1
      ? await createImageBitmap(full, {
          resizeWidth: width,
          resizeHeight: height,
          resizeQuality: 'high',
        })
      : full;
  const original = { width: full.width, height: full.height };
  if (bitmap !== full) full.close();
  const pad = new OffscreenCanvas(width, height).getContext('2d', {
    willReadFrequently: true,
  })!;
  pad.drawImage(bitmap, 0, 0);
  const pixels = bmp(width, height, pad.getImageData(0, 0, width, height).data);
  return { decoded: { bitmap, pixels, width, height, original } };
}

self.onmessage = async ({ data }: MessageEvent<{ file: Blob }>) => {
  try {
    const answer = await decode(data.file);
    const transfer = answer.decoded
      ? [answer.decoded.bitmap, answer.decoded.pixels.buffer]
      : [];
    self.postMessage(answer, { transfer });
  } catch (error) {
    self.postMessage({ unreadable: `could not be decoded: ${String(error)}` });
  }
};
