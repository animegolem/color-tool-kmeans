import { expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from 'svelte';
import { get } from 'svelte/store';
import { control } from '@gate/control';
import {
  analysisById,
  analysisError,
  analysisState,
  clearFile,
  params,
  resetAnalysis,
  setVideoState,
  valueAnalysisByKey,
  valueAnalysisErrorByKey,
  valueAnalysisLevels,
  valueAnalysisStateByKey,
  videoStateCache,
  batchParams,
  type ImageEntry,
} from '@app/lib/stores/ui';
import { clearActivePath } from '@app/lib/services/active-image';
import { clearPins, resetMultiAnalysis } from '@app/lib/stores/multi-analysis';
import { pendingVideoSwitch } from '@app/lib/stores/image';

export const emptyDataset = { width: 0, height: 0, pixels: new Uint8Array(0) };
export const tauriTarget = {
  kind: 'tauri',
  capabilities: {
    video: true,
    webviewZoom: true,
    preferenceAdapter: 'tauri-store',
  },
} as never;

export function still(id: string, path = `/media/${id}.png`): ImageEntry {
  return {
    id,
    name: `${id}.png`,
    path,
    size: 1,
    source: { kind: 'path', path },
    previewUrl: `asset://${path}`,
  };
}
export function rawVideo(id: string, path = `/media/${id}.mp4`): ImageEntry {
  return {
    id,
    name: `${id}.mp4`,
    path,
    videoPath: path,
    size: 1,
    source: { kind: 'path', path },
    previewUrl: null,
  };
}
export function selection(name: string, path = `/media/${name}`) {
  return { name, path, size: 1, blob: new Blob([]) };
}
/** Provenance travels in `iterations`, so a result can say which request produced it. */
export function result(tag: number) {
  return {
    clusters: [],
    iterations: tag,
    durationMs: 1,
    totalSamples: 1,
    variant: 'gate',
  };
}
export function rawNative(tag: number) {
  const triple = [0.5, 0.1, 0.1];
  return {
    clusters: [
      {
        count: 1,
        share: 1,
        centroidSpace: triple,
        oklab: triple,
        oklch: triple,
        rgb: { r: 1, g: 1, b: 1 },
        hsv: triple,
      },
    ],
    iterations: tag,
    durationMs: 1,
    totalSamples: 1,
    variant: 'gate',
    resultDigest: 'a'.repeat(64),
  };
}
export function valueResult(tag: number) {
  return {
    neutral: `/v/n${tag}.png`,
    neutralWidth: 1,
    neutralHeight: 1,
    preview: `/v/p${tag}.png`,
    previewWidth: 1,
    previewHeight: 1,
    bucketMap: `/v/b${tag}.png`,
    bucketMapData: [tag],
    p10: 0,
    p90: 1,
    p01: 0,
    p99: 1,
    centroids: [0.5],
    boundaries: [],
    bucketValues: [0.5],
    counts: [1],
    histogramBins: [1],
    levels: 3,
    notanMode: false,
  };
}

export async function settle(ms = 0) {
  flushSync();
  await vi.advanceTimersByTimeAsync(ms);
  flushSync();
  await vi.advanceTimersByTimeAsync(0);
  flushSync();
}

const mounted = new Set<() => void>();

export function mountView(
  component: unknown,
  props: Record<string, unknown> = {}
) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const app = mount(component as never, {
    target: host,
    props: props as never,
  });
  flushSync();
  const close = () => {
    if (!mounted.delete(close)) return;
    unmount(app);
    host.remove();
    flushSync();
  };
  mounted.add(close);
  return { host, close };
}

/** A failed replay must not leave a view subscribed to the next test's events. */
export function closeAllViews() {
  [...mounted].forEach((close) => close());
}

export const defaultParams = { ...get(params) };
export const defaultBatchParams = { ...get(batchParams) };

export function resetWorld() {
  closeAllViews();
  vi.clearAllTimers();
  for (const fn of Object.values(control)) {
    if (typeof fn === 'function' && 'mockReset' in fn)
      (fn as ReturnType<typeof vi.fn>).mockReset();
  }
  control.disk.value = null;
  clearFile();
  clearPins();
  resetMultiAnalysis();
  resetAnalysis();
  analysisById.set({});
  analysisError.set(null);
  analysisState.set('idle');
  valueAnalysisByKey.set({});
  valueAnalysisStateByKey.set({});
  valueAnalysisErrorByKey.set({});
  valueAnalysisLevels.set(3);
  videoStateCache.set({});
  setVideoState(null);
  params.set({ ...defaultParams });
  batchParams.set({ ...defaultBatchParams });
  pendingVideoSwitch.set(null);
  clearActivePath();
  control.tauriInvoke.mockResolvedValue(undefined);
  control.probeVideo.mockResolvedValue({ duration: 10, fps: 24 });
  control.extractVideoStrip.mockResolvedValue({ path: '/cache/strip.png' });
}

/**
 * A finding is a replay of a real defect. The replay PASSES while the defect reproduces.
 * If the code now behaves correctly it fails with FINDING-GONE, which tells the gate to
 * promote the rule to a hold. Any other failure is a harness error: `it.fails` could not
 * tell those two apart, so it is not used here.
 */
export function finding(
  id: string,
  title: string,
  body: () => Promise<{ correct: boolean; observed: string }>
) {
  it(`[${id}] finding: ${title}`, async () => {
    const { correct, observed } = await body();
    process.stderr.write(`GATE-OBSERVED ${id}: ${observed}\n`);
    if (correct)
      throw new Error(
        `FINDING-GONE ${id}: the correct behaviour now holds (${observed})`
      );
  });
}

export function hold(
  id: string,
  title: string,
  body: () => Promise<void> | void
) {
  it(`[${id}] holds: ${title}`, body);
}

export function permutations<T>(items: T[]): T[][] {
  if (items.length <= 1) return [items];
  return items.flatMap((item, i) =>
    permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [
      item,
      ...rest,
    ])
  );
}
export { expect, get };
