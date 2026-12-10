import { beforeEach, afterEach, describe, vi } from 'vitest';
import { flushSync } from 'svelte';
import { control, deferred, queueOn } from '@gate/control';
import {
  emptyDataset,
  expect,
  finding,
  get,
  hold,
  mountView,
  permutations,
  rawVideo,
  resetWorld,
  settle,
  still,
  valueResult,
} from '@gate/fixture';
import ValuesView from '@app/lib/views/ValuesView.svelte';
import {
  appendFile,
  images,
  setFile,
  setVideoState,
  switchToFile,
  switchToVideo,
  videoState,
} from '@app/lib/stores/ui';
import { createVideoScrubber } from '@app/lib/views/values/video-scrubber.svelte';
import { createValuesFileIngestion } from '@app/lib/views/values/file-ingestion-values.svelte';

const video = {
  path: '/media/v.mp4',
  name: 'v.mp4',
  duration: 10,
  fps: 24,
  currentTime: 0,
};

/** Real ValuesView showing a video: a frame extracted and its study ready, so the scrubber renders. */
async function openOnValues() {
  const frames = queueOn(control.extractVideoFrame);
  const studies = queueOn(control.requestValueAnalysis);
  setVideoState({ ...video });
  const view = mountView(ValuesView);
  await settle();
  await settle(251);
  expect(frames).toHaveLength(1);
  frames[0].d.resolve({ path: '/cache/1.png', timestampUsed: 0 });
  await settle();
  expect(studies).toHaveLength(1);
  studies[0].d.resolve(valueResult(1));
  await settle();
  const slider = view.host.querySelector(
    'input[type="range"]'
  ) as HTMLInputElement;
  expect(slider).not.toBeNull();
  return { view, frames, studies, slider };
}
function drag(slider: HTMLInputElement, value: number) {
  slider.value = String(value);
  slider.dispatchEvent(
    new (document.defaultView as unknown as { Event: typeof Event }).Event(
      'input',
      { bubbles: true }
    )
  );
  flushSync();
}
function pointer(slider: HTMLInputElement, type: string) {
  slider.dispatchEvent(
    new (document.defaultView as unknown as { Event: typeof Event }).Event(
      type,
      { bubbles: true }
    )
  );
  flushSync();
}
function scrubber(over: Record<string, unknown> = {}) {
  const deps = {
    getMaxDimension: () => 1000,
    onFrameExtracted: vi.fn(),
    updateVideoState: vi.fn(),
    ...over,
  };
  return { s: createVideoScrubber(deps as never), deps };
}

describe('values scrubber and video request', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetWorld();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  finding(
    'F-S1',
    'a frame finishing during a drag pulls the handle back',
    async () => {
      const { view, frames, slider } = await openOnValues();
      drag(slider, 3);
      await settle(251); // scrub end is not needed: a step during no drag starts one extraction
      pointer(slider, 'pointerup');
      await settle(251);
      expect(frames).toHaveLength(2); // an extraction for t=3 is now running
      pointer(slider, 'pointerdown');
      drag(slider, 7);
      expect(Number(slider.value)).toBe(7);
      frames[1].d.resolve({ path: '/cache/2.png', timestampUsed: 3 });
      await settle();
      const handle = Number(
        (view.host.querySelector('input[type="range"]') as HTMLInputElement)
          .value
      );
      view.close();
      return {
        correct: handle === 7,
        observed: `dragging at 7, an earlier frame finished, handle now reads ${handle}`,
      };
    }
  );

  finding(
    'F-S2',
    'a failed frame extraction tells the user nothing',
    async () => {
      const { view, frames, slider } = await openOnValues();
      pointer(slider, 'pointerdown');
      drag(slider, 4);
      pointer(slider, 'pointerup');
      await settle(251);
      expect(frames).toHaveLength(2);
      const before = view.host.textContent ?? '';
      frames[1].d.reject(new Error('ffmpeg exploded'));
      await settle();
      const after = view.host.textContent ?? '';
      const handle = Number(slider.value);
      view.close();
      return {
        correct: after !== before,
        observed: `extraction failed, page text changed=${after !== before}, handle=${handle}, picture still t=0`,
      };
    }
  );

  finding(
    'F-S3',
    'returning to Values after Colors moved the position shows an older frame at the new position',
    async () => {
      const { view, frames } = await openOnValues();
      view.close();
      setVideoState({ ...get(videoState)!, currentTime: 6 }); // Colors dragged; its decode had not landed
      const count = frames.length;
      const again = mountView(ValuesView);
      await settle();
      await settle(251);
      const newExtract = frames.length > count;
      const slider = again.host.querySelector(
        'input[type="range"]'
      ) as HTMLInputElement;
      const handle = Number(slider?.value);
      again.close();
      return {
        correct: newExtract,
        observed: `handle=${handle}, picture is t=0, new extraction=${newExtract}`,
      };
    }
  );

  finding(
    'F-S4',
    'a still clicked while a video is opening loses to the video',
    async () => {
      const probe = deferred<{ duration: number; fps: number }>();
      control.probeVideo.mockReturnValue(probe.promise);
      queueOn(control.requestValueAnalysis);
      setFile(still('s'), emptyDataset);
      appendFile(rawVideo('v'), emptyDataset);
      const view = mountView(ValuesView);
      await settle();
      switchToVideo('v');
      await settle(151);
      expect(control.probeVideo).toHaveBeenCalledTimes(1);
      switchToFile('s'); // the last click is the still
      await settle();
      probe.resolve({ duration: 10, fps: 24 });
      await settle();
      const open = get(videoState)?.path ?? null;
      view.close();
      return {
        correct: open === null,
        observed: `last click was the still, video open=${open}`,
      };
    }
  );

  finding(
    'F-S5',
    'leaving Values while a video is opening still opens it',
    async () => {
      const probe = deferred<{ duration: number; fps: number }>();
      control.probeVideo.mockReturnValue(probe.promise);
      appendFile(rawVideo('v'), emptyDataset);
      const view = mountView(ValuesView);
      await settle();
      switchToVideo('v');
      await settle(151);
      expect(control.probeVideo).toHaveBeenCalledTimes(1);
      view.close();
      probe.resolve({ duration: 10, fps: 24 });
      await settle();
      const open = get(videoState)?.path ?? null;
      return {
        correct: open === null,
        observed: `left Values, video open=${open}`,
      };
    }
  );

  hold(
    'H-S1',
    'of two video requests, in either completion order, only the newest opens',
    async () => {
      for (const order of permutations([0, 1])) {
        resetWorld();
        const probes = queueOn<{ duration: number; fps: number }>(
          control.probeVideo
        );
        const ingestion = createValuesFileIngestion({ cancelPending: vi.fn() });
        ingestion.handleVideoFile('/a.mp4', 'a.mp4');
        ingestion.handleVideoFile('/b.mp4', 'b.mp4');
        await settle();
        for (const i of order) {
          probes[i].d.resolve({ duration: 10 + i, fps: 24 });
          await settle();
        }
        expect(get(videoState)?.path).toBe('/b.mp4');
      }
    }
  );

  hold(
    'H-S2',
    'of two extractions, in either completion order, only the newest publishes',
    async () => {
      for (const order of permutations([0, 1])) {
        resetWorld();
        const frames = queueOn(control.extractVideoFrame);
        const { s, deps } = scrubber();
        s.syncFromVideoState({ ...video });
        s.scheduleFrameExtract();
        await settle(251);
        s.scheduleFrameExtract();
        await settle(251);
        expect(frames).toHaveLength(2);
        for (const i of order) {
          frames[i].d.resolve({ path: `/cache/${i}.png`, timestampUsed: 0 });
          await settle();
        }
        expect(deps.onFrameExtracted).toHaveBeenCalledTimes(1);
        expect(deps.onFrameExtracted.mock.calls[0][0]).toBe('/cache/1.png');
        s.destroy();
      }
    }
  );

  hold(
    'H-S3',
    'the extracting flag releases on success, on failure, and on a video change',
    async () => {
      const frames = queueOn(control.extractVideoFrame);
      const { s } = scrubber();
      s.syncFromVideoState({ ...video });
      s.scheduleFrameExtract();
      await settle(251);
      expect(s.extracting).toBe(true);
      frames[0].d.reject(new Error('no'));
      await settle();
      expect(s.extracting).toBe(false);
      s.scheduleFrameExtract();
      await settle(251);
      expect(s.extracting).toBe(true);
      s.syncFromVideoState({ ...video, path: '/other.mp4' });
      expect(s.extracting).toBe(false);
      s.destroy();
    }
  );

  hold(
    'H-S4',
    'control: releasing the scrubber extracts the frame at the new position',
    async () => {
      const frames = queueOn(control.extractVideoFrame);
      const { s, deps } = scrubber();
      s.syncFromVideoState({ ...video });
      s.handleScrubStart();
      s.currentTime = 5;
      s.handleScrubEnd();
      await settle(251);
      expect(frames).toHaveLength(1);
      expect((frames[0].args[0] as { timestamp: number }).timestamp).toBe(5);
      frames[0].d.resolve({ path: '/cache/5.png', timestampUsed: 5 });
      await settle();
      expect(deps.onFrameExtracted).toHaveBeenCalledTimes(1);
      expect(deps.updateVideoState).toHaveBeenCalledWith(5, '/cache/5.png');
      s.destroy();
    }
  );

  hold(
    'H-S5',
    'a video already open or already opening is not requested twice',
    async () => {
      const probes = queueOn<{ duration: number; fps: number }>(
        control.probeVideo
      );
      const ingestion = createValuesFileIngestion({ cancelPending: vi.fn() });
      ingestion.handleVideoFile('/a.mp4', 'a.mp4');
      ingestion.handleVideoFile('/a.mp4', 'a.mp4');
      expect(probes).toHaveLength(1);
      expect(get(images)).toHaveLength(0);
      probes[0].d.resolve({ duration: 10, fps: 24 });
      await settle();
      ingestion.handleVideoFile('/a.mp4', 'a.mp4');
      expect(probes).toHaveLength(1);
    }
  );
});
