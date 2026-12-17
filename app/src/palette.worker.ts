// One palette from color-core, then done. The shell ends this worker to stop it, so nothing here listens for stop.
import init, {
  analyze_image,
} from '../../color-core-wasm/pkg-web/color_core_wasm.js';
import type { Settings } from './source.ts';

export type Cluster = {
  share: number;
  rgb: { r: number; g: number; b: number };
  /** L 0..1, C, h in degrees. */
  oklch: [number, number, number];
  /** L, a, b. */
  oklab: [number, number, number];
};

/** The pixel count, from the BMP header decode.worker.ts writes. */
const size = (bmp: Uint8Array) => {
  const v = new DataView(bmp.buffer, bmp.byteOffset);
  return v.getInt32(18, true) * Math.abs(v.getInt32(22, true));
};
/**
 * How densely to sample (color-core's quality presets: every 4th pixel across and down at 2, every 2nd at 3, every
 * pixel at 4). Big pictures need every 4th; small ones would give too few samples, so they are read more densely.
 */
export const qualityFor = (pixels: number) =>
  pixels >= 16 * 45_000 ? 2 : pixels >= 4 * 45_000 ? 3 : 4;

self.onmessage = async ({
  data,
}: MessageEvent<{
  wasm: WebAssembly.Module;
  pixels: Uint8Array;
  settings: Settings;
}>) => {
  try {
    const started = performance.now();
    await init({ module_or_path: data.wasm });
    // Always the full palette. Skip largest only hides rows (color-core drops them after clustering), and Grade
    // needs every centre, or a skipped colour's pixels would follow the wrong one.
    const { colours, mergeClose } = data.settings;
    // quality is always given: without it color-core samples by max_samples, whose default is one.
    const params = {
      k: colours,
      quality: qualityFor(size(data.pixels)),
      ignoreTopN: 0,
      mergeThreshold: mergeClose,
    };
    const { clusters, totalSamples } = analyze_image(data.pixels, params);
    if (!(totalSamples > 0)) throw new Error('no samples');
    const out: Cluster[] = clusters.map((c: Cluster) => ({
      share: c.share,
      rgb: c.rgb,
      oklch: c.oklch,
      oklab: c.oklab,
    }));
    self.postMessage({
      clusters: out,
      samples: totalSamples,
      ms: performance.now() - started,
    });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
