import { beforeEach, afterEach, describe, vi } from 'vitest';
import fc from 'fast-check';
import { control, queueOn } from '@gate/control';
import {
  emptyDataset,
  expect,
  finding,
  get,
  hold,
  mountView,
  rawVideo,
  resetWorld,
  selection,
  settle,
  still,
  tauriTarget,
} from '@gate/fixture';
import HomeView from '@app/lib/views/HomeView.svelte';
import { createVideoController } from '@app/lib/views/home/video-controller.svelte';
import BatchView from '@app/lib/views/BatchView.svelte';
import {
  activeImageId,
  appendFile,
  cacheVideoState,
  clearFile,
  images,
  removeFile,
  requestMediaLoad,
  selectedFile,
  setFile,
  getCachedVideoState,
  setVideoState,
  switchToFile,
  switchToVideo,
  videoState,
  videoStateCache,
} from '@app/lib/stores/ui';
import { getResourceCounts } from '@app/lib/stores/image';
import { pinnedImageIds, togglePin } from '@app/lib/stores/multi-analysis';

describe('library', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetWorld();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  finding(
    'F-L1',
    'clicking a video and then a still within 150 ms lands on the video',
    async () => {
      const view = mountView(HomeView, { runtimeTarget: tauriTarget });
      setFile(still('s'), emptyDataset);
      appendFile(rawVideo('v'), emptyDataset);
      await settle(1000);
      switchToVideo('v');
      switchToFile('s');
      await settle(151);
      const loaded = control.probeVideo.mock.calls.length;
      view.close();
      return {
        correct: loaded === 0,
        observed: `last click was the still, video loads=${loaded}`,
      };
    }
  );

  finding(
    'F-L2',
    'a video clicked where nothing consumes it fires later, on another page',
    async () => {
      appendFile(rawVideo('v'), emptyDataset);
      switchToVideo('v'); // Settings: dimmed but clickable, no consumer mounted
      await settle(151);
      const view = mountView(HomeView, { runtimeTarget: tauriTarget });
      await settle();
      const loaded = control.probeVideo.mock.calls.length;
      view.close();
      return {
        correct: loaded === 0,
        observed: `video loads on entering Colors=${loaded}`,
      };
    }
  );

  finding(
    'F-L3',
    'adding a still from Batch leaves the previous video active',
    async () => {
      setVideoState({
        path: '/media/v.mp4',
        name: 'v.mp4',
        duration: 10,
        fps: 24,
        currentTime: 0,
      });
      control.openMediaFiles.mockResolvedValue([selection('n.png')]);
      const view = mountView(BatchView);
      await settle(1);
      requestMediaLoad();
      await settle();
      const active = get(selectedFile)?.name;
      expect(active).toBe('n.png');
      const vs = get(videoState)?.path ?? null;
      view.close();
      return {
        correct: vs === null,
        observed: `active=${active} video still set=${vs}`,
      };
    }
  );

  // Genga's test for F-L4: closed as known behaviour unless a re-added video comes back stale. It does.
  finding(
    'F-L4',
    'a video removed from the library and added again reopens at its old position, with its old frame',
    async () => {
      queueOn(control.extractVideoStrip);
      const frames = queueOn<{ path: string; timestampUsed: number }>(
        control.extractVideoFrame
      );
      control.probeVideo.mockReset();
      control.probeVideo.mockResolvedValue({ duration: 10, fps: 24 });
      const deps = {
        isNativeModeActive: () => true,
        buildPreviewUrl: (x: { path?: string }) => `asset://${x.path}`,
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
        getCachedVideoState,
        cacheVideoState,
        findExistingFrameId: () => null,
        seedAnalysisKey: vi.fn(),
        hasAnalysisForImage: () => false,
      };
      const c = createVideoController(deps as never);
      appendFile(rawVideo('v'), emptyDataset);
      c.loadVideoSelection(selection('v.mp4') as never);
      await settle(260);
      frames[0].d.resolve({
        path: '/cache/video-frame-old.png',
        timestampUsed: 0,
      });
      await settle();
      c.stepVideoFrames(72); // to 3 s
      await settle(260);
      frames[1].d.resolve({
        path: '/cache/video-frame-old.png',
        timestampUsed: 3,
      });
      await settle();
      c.loadVideoSelection(selection('other.mp4') as never); // leave it; its position is cached
      await settle();
      removeFile('v');
      appendFile(rawVideo('v'), emptyDataset); // the same file, added again
      c.loadVideoSelection(selection('v.mp4') as never);
      await settle();
      return {
        correct:
          c.videoCurrentTime === 0 &&
          control.probeVideo.mock.calls.length === 3,
        observed: `re-added v.mp4 opens at ${c.videoCurrentTime} s, poster=${c.videoPosterPath ?? 'none'}, probed again=${control.probeVideo.mock.calls.length === 3}`,
      };
    }
  );

  // Cannot fail on main, where Colors has no FeedbackState. Seen failing on the held IMP-208 patch.
  hold(
    'H-L4',
    'arriving on Colors with a video but no frame yet renders without throwing',
    async () => {
      queueOn(control.extractVideoFrame);
      setVideoState({
        path: '/media/v.mp4',
        name: 'v.mp4',
        duration: 10,
        fps: 24,
        currentTime: 0,
      });
      const view = mountView(HomeView, { runtimeTarget: tauriTarget });
      await settle();
      view.close();
    }
  );

  hold(
    'H-L1',
    'after any library operations, selection and pins stay inside the library',
    () => {
      const id = fc.constantFrom('a', 'b', 'c', 'v');
      const op = fc.oneof(
        fc.record({ t: fc.constant('set'), id }),
        fc.record({ t: fc.constant('append'), id }),
        fc.record({ t: fc.constant('remove'), id }),
        fc.record({ t: fc.constant('switch'), id }),
        fc.record({ t: fc.constant('pin'), id }),
        fc.record({ t: fc.constant('clear'), id })
      );
      const entry = (i: string) => (i === 'v' ? rawVideo('v') : still(i));
      fc.assert(
        fc.property(fc.array(op, { maxLength: 24 }), (ops) => {
          resetWorld();
          for (const o of ops) {
            if (o.t === 'set') setFile(entry(o.id), emptyDataset);
            if (o.t === 'append') appendFile(entry(o.id), emptyDataset);
            if (o.t === 'remove') removeFile(o.id);
            if (o.t === 'switch') switchToFile(o.id);
            if (o.t === 'pin' && get(images).some((i) => i.id === o.id))
              togglePin(o.id);
            if (o.t === 'clear') clearFile();
            const ids = get(images).map((i) => i.id);
            const active = get(activeImageId);
            expect(new Set(ids).size).toBe(ids.length);
            if (active !== null) expect(ids).toContain(active);
            for (const p of get(pinnedImageIds)) expect(ids).toContain(p);
            if (active !== null) expect(get(selectedFile)?.id).toBe(active);
            expect(getResourceCounts().datasets).toBe(ids.length);
          }
        }),
        { numRuns: 300, seed: 20261109 }
      );
    }
  );

  hold('H-L2', 'a duplicate path registers nothing new', () => {
    setFile(still('a'), emptyDataset);
    appendFile(still('a2', '/media/a.png'), emptyDataset);
    setFile(still('a3', '/media/a.png'), emptyDataset);
    expect(get(images).map((i) => i.id)).toEqual(['a']);
    expect(getResourceCounts().datasets).toBe(1);
    expect(get(activeImageId)).toBe('a');
  });

  hold('H-L3', 'removing the active image never promotes a raw video', () => {
    setFile(still('a'), emptyDataset);
    appendFile(rawVideo('v'), emptyDataset);
    removeFile('a');
    expect(get(activeImageId)).toBeNull();
  });
});
