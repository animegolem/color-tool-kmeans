// Decodes one picture, once. The browser decodes it, so the pixels analysed are the pixels shown, colour-managed to
// sRGB the same way. Larger pictures are scaled once to LONG_SIDE, the most the palette ever samples (quality 2).
// The shell ends this worker to stop it.
export const LONG_SIDE = 2200;

/** color-core reads encoded images. A BMP is the cheapest to write: a header, then the pixels, bottom row last. */
function bmp(
  width: number,
  height: number,
  rgba: Uint8ClampedArray
): Uint8Array {
  const row = (width * 3 + 3) & ~3;
  const out = new Uint8Array(54 + row * height);
  const head = new DataView(out.buffer);
  out.set([0x42, 0x4d]);
  head.setUint32(2, out.length, true);
  head.setUint32(10, 54, true);
  head.setUint32(14, 40, true);
  head.setInt32(18, width, true);
  head.setInt32(22, -height, true); // top row first
  head.setUint16(26, 1, true);
  head.setUint16(28, 24, true);
  for (let y = 0; y < height; y += 1) {
    for (
      let x = 0, to = 54 + y * row, from = y * width * 4;
      x < width;
      x += 1, to += 3, from += 4
    ) {
      out[to] = rgba[from + 2];
      out[to + 1] = rgba[from + 1];
      out[to + 2] = rgba[from];
    }
  }
  return out;
}

self.onmessage = async ({ data }: MessageEvent<{ file: Blob }>) => {
  let full: ImageBitmap;
  try {
    full = await createImageBitmap(data.file);
  } catch {
    return self.postMessage({
      unreadable: 'not a picture this browser can read',
    });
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
  self.postMessage(
    { decoded: { bitmap, pixels, width, height, original } },
    { transfer: [bitmap, pixels.buffer] }
  );
};
