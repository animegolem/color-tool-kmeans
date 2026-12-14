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
};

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
    const { colours, skipLargest, mergeClose } = data.settings;
    // quality is always given: without it color-core falls back to sampling with max_samples, whose default is one.
    const params = {
      k: colours,
      quality: 2,
      ignoreTopN: skipLargest,
      mergeThreshold: mergeClose,
    };
    const { clusters, totalSamples } = analyze_image(data.pixels, params);
    const pixelCount = (data.pixels.length - 54) / 3;
    if (!(totalSamples >= Math.min(10_000, pixelCount / 4)))
      throw new Error(`only ${totalSamples} samples`);
    const out: Cluster[] = clusters.map((c: Cluster) => ({
      share: c.share,
      rgb: c.rgb,
      oklch: c.oklch,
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
