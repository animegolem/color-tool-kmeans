// The <video> element's position against the controller's (views/home/video-controller.svelte.ts).
// NOT real media. The element is a plain object, and the test fires loadedmetadata and seeked by calling the
// handlers VideoPanel.svelte:61-63 binds. So these replays fix an event order; they do not show that WebKit
// produces it. What they do show is what the real handlers do once that order happens.
import { beforeEach, afterEach, describe, vi } from 'vitest';
import { control, queueOn } from '@gate/control';
import {
  expect,
  finding,
  hold,
  permutations,
  resetWorld,
  selection,
  settle,
} from '@gate/fixture';
import { createVideoController } from '@app/lib/views/home/video-controller.svelte';
import type { VideoCacheEntry } from '@app/lib/stores/ui';

// A class instance, as a real HTMLVideoElement is: Svelte's $state proxies plain objects, not instances.
class FakeVideo {
  currentTime = 0;
  readyState = 0;
  videoWidth = 1920;
  videoHeight = 1080;
  error = null;
  seekable = { length: 0, end: () => 0 };
  pause = vi.fn();
  load = vi.fn();
  canPlayType = () => 'probably';
  constructor(public duration: number) {}
}
const fakeVideo = (duration: number) => new FakeVideo(duration);
const saved = (currentTime: number): VideoCacheEntry => ({
  duration: 10,
  fps: 24,
  currentTime,
  stripPath: '/cache/s.png',
  stripId: 's',
  posterPath: '/cache/p.png',
  frameId: 'f1',
});

function controller(cached: Record<string, VideoCacheEntry>) {
  const cache = new Map(Object.entries(cached));
  const deps = {
    isNativeModeActive: () => true,
    buildPreviewUrl: (s: { path?: string }) => `asset://${s.path}`,
    maxDimensionForQuality: () => 1000,
    setFile: vi.fn(),
    setVideoState: vi.fn(),
    clearFile: vi.fn(),
    getQuality: () => 2,
    setBannerMessage: vi.fn(),
    scheduleAnalysisWith: vi.fn(),
    getCurrentParams: () => ({}),
    clearLastRequestKey: vi.fn(),
    captureAnalysisScroll: vi.fn(),
    getVideoStripMode: () => 'filmstrip' as const,
    getCachedVideoState: (p: string) => cache.get(p) ?? null,
    cacheVideoState: (p: string, e: VideoCacheEntry) => void cache.set(p, e),
    findExistingFrameId: () => null,
    seedAnalysisKey: vi.fn(),
    hasAnalysisForImage: () => true,
  };
  const c = createVideoController(deps as never);
  return { c, deps };
}
function world() {
  control.probeVideo.mockReset();
  control.probeVideo.mockResolvedValue({ duration: 20, fps: 24 });
  queueOn(control.extractVideoStrip);
  // Frame decodes answer at once: they run one at a time, so a pending one would hold back the next.
  const frames: { args: unknown[] }[] = [];
  control.extractVideoFrame.mockImplementation(
    async (req: { frameId: string; timestamp: number }) => {
      frames.push({ args: [req] });
      return {
        path: `/cache/${req.frameId}.png`,
        timestampUsed: req.timestamp,
      };
    }
  );
  return frames;
}
const at = (f: { args: unknown[] }) =>
  (f.args[0] as { timestamp: number }).timestamp;

describe('video element position', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetWorld();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  finding(
    'F-K1',
    'a frame step made before the element loads is undone by the saved position; the palette is for the step',
    async () => {
      const outcomes: string[] = [];
      let wrong = 0;
      for (const order of permutations(['step', 'metadata', 'decode'])) {
        resetWorld();
        const frames = world();
        const { c } = controller({ '/media/a.mp4': saved(5) });
        const el = fakeVideo(10);
        c.setVideoElementRef(el as never);
        c.loadVideoSelection(selection('a.mp4') as never); // restored at 5 s, element not loaded yet
        await settle(10);
        for (const step of order) {
          if (step === 'step') c.stepVideoFrames(24); // the user asks for 6 s
          if (step === 'metadata') c.handleVideoMetadata();
          if (step === 'decode') await settle(251);
        }
        await settle(251);
        const decoded = frames.length ? at(frames.at(-1)!) : null;
        const ok =
          c.videoCurrentTime === 6 && el.currentTime === 6 && decoded === 6;
        if (!ok) wrong += 1;
        outcomes.push(
          `${order.join('>')}: time=${c.videoCurrentTime} element=${el.currentTime} decoded=${decoded}`
        );
      }
      return {
        correct: wrong === 0,
        observed: `${wrong} of 6 orders lose the step. ${outcomes.filter((o) => !o.includes('time=6 element=6 decoded=6')).join('; ')}`,
      };
    }
  );

  finding(
    'F-K2',
    "switch away from a restored video before it loads: the next video opens at the first one's saved time",
    async () => {
      world();
      const { c } = controller({ '/media/a.mp4': saved(5) });
      const el = fakeVideo(20);
      c.setVideoElementRef(el as never);
      c.loadVideoSelection(selection('a.mp4') as never); // restored at 5 s
      await settle(10);
      c.loadVideoSelection(selection('b.mp4') as never); // new, before a's element loaded
      await settle();
      expect(c.videoCurrentTime).toBe(0); // precondition: b starts at 0
      c.handleVideoMetadata(); // b's metadata
      await settle();
      return {
        correct: c.videoCurrentTime === 0 && el.currentTime === 0,
        observed: `b.mp4 after its metadata: time=${c.videoCurrentTime}, element=${el.currentTime}`,
      };
    }
  );

  hold(
    'H-K1',
    'control: a restored video, left alone, lands at its saved time when the element loads',
    async () => {
      world();
      const { c } = controller({ '/media/a.mp4': saved(5) });
      const el = fakeVideo(10);
      c.setVideoElementRef(el as never);
      c.loadVideoSelection(selection('a.mp4') as never);
      await settle(10);
      el.currentTime = 0; // the element starts at 0
      c.handleVideoMetadata();
      expect(el.currentTime).toBe(5);
      expect(c.videoCurrentTime).toBe(5);
    }
  );

  hold(
    'H-K2',
    'a seeked event before the restore lands does not overwrite the saved time',
    async () => {
      world();
      const { c } = controller({ '/media/a.mp4': saved(5) });
      const el = fakeVideo(10);
      c.setVideoElementRef(el as never);
      c.loadVideoSelection(selection('a.mp4') as never);
      await settle(10);
      el.currentTime = 0; // the reset's seek to 0 reports back
      c.handleVideoSeeked();
      expect(c.videoCurrentTime).toBe(5);
    }
  );

  hold(
    'H-K3',
    "control: once loaded, a seeked event brings the controller to the element's time",
    async () => {
      world();
      const { c, deps } = controller({ '/media/a.mp4': saved(5) });
      const el = fakeVideo(10);
      c.setVideoElementRef(el as never);
      c.loadVideoSelection(selection('a.mp4') as never);
      await settle(10);
      c.handleVideoMetadata();
      deps.setVideoState.mockClear();
      el.currentTime = 7;
      c.handleVideoSeeked();
      expect(c.videoCurrentTime).toBe(7);
      expect(deps.setVideoState).toHaveBeenCalled();
    }
  );
});
