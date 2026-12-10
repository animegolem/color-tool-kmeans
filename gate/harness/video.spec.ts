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

function controller(over: Record<string, unknown> = {}) {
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
    getCachedVideoState: vi.fn(() => null),
    cacheVideoState: vi.fn(),
    findExistingFrameId: () => null,
    seedAnalysisKey: vi.fn(),
    hasAnalysisForImage: () => false,
    ...over,
  };
  return { c: createVideoController(deps as never), deps };
}
const frame = (path: string, t = 0) => ({ path, timestampUsed: t });

describe('video', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetWorld();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  finding(
    'F-D1',
    'resetting during a decode leaves the frame controls disabled',
    async () => {
      queueOn(control.extractVideoFrame);
      control.probeVideo.mockReset();
      control.probeVideo
        .mockResolvedValueOnce({ duration: 10, fps: 24 })
        .mockRejectedValueOnce(new Error('unreadable'));
      const { c } = controller();
      c.loadVideoSelection(selection('a.mp4') as never);
      await settle();
      await settle(251);
      expect(c.frameDecoding).toBe(true);
      c.loadVideoSelection(selection('b.mp4') as never);
      await settle(1000);
      return {
        correct: c.frameDecoding === false,
        observed: `frameDecoding=${c.frameDecoding} after the new load failed its probe`,
      };
    }
  );

  finding(
    'F-D2',
    'a scrub right after restoring a video skips analysis of the new frame',
    async () => {
      const frames = queueOn(control.extractVideoFrame);
      const cached: VideoCacheEntry = {
        duration: 10,
        fps: 24,
        currentTime: 2,
        stripPath: '/s.png',
        stripId: 's',
        posterPath: '/p.png',
        frameId: 'f1',
      };
      const { c, deps } = controller({
        getCachedVideoState: () => cached,
        hasAnalysisForImage: () => true,
      });
      c.loadVideoSelection(selection('a.mp4') as never);
      await settle(50);
      c.stepVideoFrames(24); // one second later, inside the 250 ms restore decode
      await settle(251);
      frames[0].d.resolve(frame('/cache/f1.png', 3));
      await settle();
      expect(deps.setFile).toHaveBeenCalledTimes(1);
      const scheduled = deps.scheduleAnalysisWith.mock.calls.length;
      return {
        correct: scheduled === 1,
        observed: `new frame decoded at t=3, analyses scheduled=${scheduled}`,
      };
    }
  );

  finding(
    'F-D3',
    'leaving a video mid-scrub restores a frame paired with the older palette',
    async () => {
      const frames = queueOn(control.extractVideoFrame);
      const cache = new Map<string, VideoCacheEntry>();
      const { c, deps } = controller({
        getCachedVideoState: (p: string) => cache.get(p) ?? null,
        cacheVideoState: (p: string, e: VideoCacheEntry) => cache.set(p, e),
        hasAnalysisForImage: () => true,
      });
      c.loadVideoSelection(selection('a.mp4') as never);
      await settle();
      await settle(251);
      frames[0].d.resolve(frame('/cache/f1.png', 0));
      await settle();
      deps.scheduleAnalysisWith.mockClear(); // the palette in the cache is for t=0
      c.stepVideoFrames(24); // scrub to t=1, then leave before its decode
      c.loadVideoSelection(selection('b.mp4') as never);
      await settle();
      c.loadVideoSelection(selection('a.mp4') as never);
      await settle(251);
      frames.at(-1)!.d.resolve(frame('/cache/f1.png', 1));
      await settle();
      expect(deps.setFile).toHaveBeenCalledTimes(2);
      expect(c.videoCurrentTime).toBe(1);
      const scheduled = deps.scheduleAnalysisWith.mock.calls.length;
      return {
        correct: scheduled > 0,
        observed: `restored frame t=1, cached palette t=0, analyses scheduled=${scheduled}`,
      };
    }
  );

  hold(
    'H-D4',
    'control: a freshly decoded frame is sent for analysis',
    async () => {
      const frames = queueOn(control.extractVideoFrame);
      const { c, deps } = controller();
      c.loadVideoSelection(selection('a.mp4') as never);
      await settle();
      await settle(251);
      frames[0].d.resolve(frame('/cache/f1.png'));
      await settle();
      expect(deps.scheduleAnalysisWith).toHaveBeenCalledTimes(1);
    }
  );

  hold(
    'H-D1',
    'a decode superseded by a new video never publishes',
    async () => {
      const frames = queueOn(control.extractVideoFrame);
      const { c, deps } = controller();
      c.loadVideoSelection(selection('a.mp4') as never);
      await settle();
      await settle(251);
      c.loadVideoSelection(selection('b.mp4') as never);
      await settle();
      await settle(251);
      frames[0].d.resolve(frame('/cache/a.png'));
      await settle();
      expect(deps.setFile).not.toHaveBeenCalled();
      frames[1].d.resolve(frame('/cache/b.png'));
      await settle();
      expect(deps.setFile).toHaveBeenCalledTimes(1);
      expect(deps.setFile.mock.calls[0][0].videoPath).toBe('/media/b.mp4');
    }
  );

  hold('H-D2', 'decodes of one frame id run one at a time', async () => {
    const frames = queueOn(control.extractVideoFrame);
    const { c } = controller();
    c.loadVideoSelection(selection('a.mp4') as never);
    await settle();
    await settle(251);
    c.stepVideoFrames(24);
    await settle(251);
    expect(frames).toHaveLength(1);
    frames[0].d.resolve(frame('/cache/a.png'));
    await settle();
    expect(frames).toHaveLength(2);
  });

  hold(
    'H-D3',
    'clearing the video cancels a decode still waiting on its timer',
    async () => {
      const frames = queueOn(control.extractVideoFrame);
      const { c } = controller();
      c.loadVideoSelection(selection('a.mp4') as never);
      await settle();
      c.clearVideoSelection();
      await settle(1000);
      expect(frames).toHaveLength(0);
    }
  );
});
