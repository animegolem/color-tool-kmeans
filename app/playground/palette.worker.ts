// One palette or one notan, then done. The Job Runner stops this by ending the worker, so nothing here has to listen.
import init, {
  analyze_image,
} from '/color-core-wasm/pkg-web/color_core_wasm.js';

type Frame = { width: number; height: number; rgba: Uint8ClampedArray };

/** color-core reads encoded images. A BMP is the cheapest one to write: a header, then the pixels. */
function bmp({ width, height, rgba }: Frame): Uint8Array {
  const row = (width * 3 + 3) & ~3;
  const out = new Uint8Array(54 + row * height);
  const head = new DataView(out.buffer);
  out.set([0x42, 0x4d]);
  head.setUint32(2, out.length, true);
  head.setUint32(10, 54, true);
  head.setUint32(14, 40, true);
  head.setInt32(18, width, true);
  head.setInt32(22, -height, true);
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

/** A stand-in for the real value study: equal shares of the pixels, from dark to light. */
function notan({ width, height, rgba }: Frame, levels: number): ImageData {
  const light = new Uint8Array(width * height);
  const count = new Uint32Array(256);
  for (let i = 0; i < light.length; i += 1) {
    light[i] =
      0.2126 * rgba[i * 4] +
      0.7152 * rgba[i * 4 + 1] +
      0.0722 * rgba[i * 4 + 2];
    count[light[i]] += 1;
  }
  const tone = new Uint8Array(256);
  for (let v = 0, sum = 0; v < 256; v += 1) {
    tone[v] =
      (Math.min(levels - 1, Math.floor((sum / light.length) * levels)) * 255) /
      (levels - 1);
    sum += count[v];
  }
  const out = new ImageData(width, height);
  for (let i = 0; i < light.length; i += 1)
    out.data.set([tone[light[i]], tone[light[i]], tone[light[i]], 255], i * 4);
  return out;
}

self.onmessage = async ({ data }: MessageEvent) => {
  try {
    const started = performance.now();
    if (data.kind === 'notan')
      return self.postMessage({
        ok: notan(data.frame, data.levels),
        ms: performance.now() - started,
      });
    await init({ module_or_path: data.wasm });
    const params = {
      k: data.k,
      quality: 2,
      ignoreTopN: 0,
      mergeThreshold: 0,
      minLum: 0,
      tol: 0.001,
      maxIter: 40,
      seed: 1,
      snapToReal: false,
    };
    const { clusters, totalSamples } = analyze_image(bmp(data.frame), params);
    self.postMessage({
      ok: clusters,
      samples: totalSamples,
      ms: performance.now() - started,
    });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
