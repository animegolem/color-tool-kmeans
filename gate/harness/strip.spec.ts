// The timeline strip on Colors, against the real video controller (views/home/video-controller.svelte.ts).
// A mode change is what HomeView's strip-mode subscription does: the mode getter changes, then regenerateStrip().
import { beforeEach, afterEach, describe, vi } from 'vitest';
import { control, queueOn } from '@gate/control';
import {
  expect,
  finding,
  hold,
  resetWorld,
  selection,
  settle,
} from '@gate/fixture';
import { createVideoController } from '@app/lib/views/home/video-controller.svelte';
import type { VideoCacheEntry } from '@app/lib/stores/ui';

type Mode = 'filmstrip' | 'barcode';
let mode: Mode = 'filmstrip';

function controller() {
  const cache = new Map<string, VideoCacheEntry>();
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
    getVideoStripMode: () => mode,
    getCachedVideoState: (p: string) => cache.get(p) ?? null,
    cacheVideoState: (p: string, e: VideoCacheEntry) => void cache.set(p, e),
    findExistingFrameId: () => null,
    seedAnalysisKey: vi.fn(),
    hasAnalysisForImage: () => false,
  };
  return { c: createVideoController(deps as never), deps };
}
type Strip = { path: string };
function world(duration = 10, fps = 24) {
  queueOn(control.extractVideoFrame); // posters stay pending; they are not under test here
  control.probeVideo.mockReset();
  control.probeVideo.mockResolvedValue({ duration, fps });
  return queueOn<Strip>(control.extractVideoStrip);
}
const req = (s: { args: unknown[] }) =>
  s.args[0] as { path: string; stripMode: Mode };
const open = async (c: ReturnType<typeof controller>['c'], name: string) => {
  c.loadVideoSelection(selection(name) as never);
  await settle();
};
const setMode = async (c: ReturnType<typeof controller>['c'], m: Mode) => {
  mode = m;
  c.regenerateStrip();
  await settle();
};

describe('video strip', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetWorld();
    mode = 'filmstrip';
  });
  afterEach(() => {
    vi.useRealTimers();
    mode = 'filmstrip';
  });

  finding(
    'F-T1',
    'leave a video while its strip builds, come back after it finished: no strip, and none on the way',
    async () => {
      const strips = world();
      const { c } = controller();
      await open(c, 'a.mp4');
      expect(strips).toHaveLength(1);
      await open(c, 'b.mp4');
      strips[0].d.resolve({ path: '/cache/strip-a.png' }); // a's strip ends while b is on screen
      await settle();
      await open(c, 'a.mp4'); // back to a, from the session cache
      await settle(300);
      const asked = strips.length - 2;
      return {
        correct: c.videoStripUrl !== null || c.videoStripPending || asked > 0,
        observed: `back on a.mp4: strip=${c.videoStripUrl ?? 'none'}, building=${c.videoStripPending}, new requests=${asked}`,
      };
    }
  );

  finding(
    'F-T2',
    'a strip that fails, or is refused for length in barcode mode, leaves an empty bar and says nothing',
    async () => {
      const strips = world();
      const first = controller();
      await open(first.c, 'a.mp4');
      strips[0].d.reject(new Error('ffmpeg exited 1'));
      await settle();
      const failedSaid = first.deps.setBannerMessage.mock.calls.length > 0;
      const failedEmpty =
        first.c.videoStripUrl === null && !first.c.videoStripPending;

      resetWorld();
      const long = world(4000, 24); // 96 000 frames, over the 90 000 limit
      mode = 'barcode';
      const second = controller();
      await open(second.c, 'long.mp4');
      const refusedSaid = second.deps.setBannerMessage.mock.calls.length > 0;
      const refusedEmpty =
        long.length === 0 &&
        second.c.videoStripUrl === null &&
        !second.c.videoStripPending;
      expect(failedEmpty && refusedEmpty).toBe(true); // precondition: both left the bar empty
      return {
        correct: failedSaid && refusedSaid,
        observed: `failed strip: message=${failedSaid}; refused barcode: message=${refusedSaid}`,
      };
    }
  );

  finding(
    'F-T3',
    'change strip mode on another video, come back: the first video shows its strip in the old mode',
    async () => {
      const strips = world();
      const { c } = controller();
      await open(c, 'a.mp4');
      strips[0].d.resolve({ path: '/cache/strip-a-filmstrip.png' });
      await settle();
      expect(c.videoStripUrl).toContain('strip-a-filmstrip');
      await open(c, 'b.mp4');
      await setMode(c, 'barcode'); // regenerates b only
      await open(c, 'a.mp4');
      const url = c.videoStripUrl;
      return {
        correct:
          url === null ? c.videoStripPending : !url.includes('filmstrip'),
        observed: `mode=barcode, a.mp4 shows ${url ?? 'nothing'} (building=${c.videoStripPending})`,
      };
    }
  );

  finding(
    'F-T4',
    'leave a video before its length is known, come back: it never learns it',
    async () => {
      queueOn(control.extractVideoFrame);
      queueOn(control.extractVideoStrip);
      control.probeVideo.mockReset();
      const probes = queueOn<{ duration: number; fps: number }>(
        control.probeVideo
      );
      const { c } = controller();
      await open(c, 'a.mp4');
      await open(c, 'b.mp4');
      probes[0].d.resolve({ duration: 10, fps: 24 }); // a's answer arrives while b is on screen
      probes[1].d.resolve({ duration: 20, fps: 24 });
      await settle();
      expect(c.videoDuration).toBe(20); // precondition: b learned its own length
      await open(c, 'a.mp4');
      await settle(300);
      const asked = probes.length - 2;
      return {
        correct: c.videoDuration > 0 || asked > 0,
        observed: `back on a.mp4: duration=${c.videoDuration}, probes asked again=${asked}`,
      };
    }
  );

  hold(
    'H-T1',
    'after a mode change, the strip from the old mode never shows; the new one does',
    async () => {
      const strips = world();
      const { c } = controller();
      await open(c, 'a.mp4');
      await setMode(c, 'barcode');
      expect(strips.map((s) => req(s).stripMode)).toEqual([
        'filmstrip',
        'barcode',
      ]);
      strips[0].d.resolve({ path: '/cache/old-filmstrip.png' });
      await settle();
      expect(c.videoStripUrl).toBeNull();
      strips[1].d.resolve({ path: '/cache/new-barcode.png' });
      await settle();
      expect(c.videoStripUrl).toContain('new-barcode');
    }
  );

  hold(
    'H-T2',
    "a strip for a video you left never shows on the video on screen; that video's own one does",
    async () => {
      const strips = world();
      const { c } = controller();
      await open(c, 'a.mp4');
      await open(c, 'b.mp4');
      expect(strips.map((s) => req(s).path)).toEqual([
        '/media/a.mp4',
        '/media/b.mp4',
      ]);
      strips[0].d.resolve({ path: '/cache/strip-a.png' });
      await settle();
      expect(c.videoStripUrl).toBeNull();
      expect(c.videoStripPending).toBe(true);
      strips[1].d.resolve({ path: '/cache/strip-b.png' });
      await settle();
      expect(c.videoStripUrl).toContain('strip-b');
    }
  );

  hold(
    'H-T3',
    'an old strip failing does not take down the placeholder of the one replacing it',
    async () => {
      const strips = world();
      const { c } = controller();
      await open(c, 'a.mp4');
      await setMode(c, 'barcode');
      strips[0].d.reject(new Error('cancelled by the user'));
      await settle();
      expect(c.videoStripPending).toBe(true);
    }
  );

  hold(
    'H-T4',
    'control: come back to a video while its strip still builds, and it shows when it ends',
    async () => {
      const strips = world();
      const { c } = controller();
      await open(c, 'a.mp4');
      await open(c, 'b.mp4');
      await open(c, 'a.mp4'); // from the cache, with the same strip id
      strips[0].d.resolve({ path: '/cache/strip-a.png' });
      await settle();
      expect(c.videoStripUrl).toContain('strip-a');
    }
  );

  hold('H-T5', 'a failed strip takes down "Building strip…"', async () => {
    const strips = world();
    const { c } = controller();
    await open(c, 'a.mp4');
    expect(c.videoStripPending).toBe(true);
    strips[0].d.reject(new Error('ffmpeg exited 1'));
    await settle();
    expect(c.videoStripPending).toBe(false);
  });
});
