import { beforeEach, afterEach, describe, vi } from 'vitest';
import { control, queueOn } from '@gate/control';
import {
  emptyDataset,
  expect,
  finding,
  get,
  hold,
  mountView,
  permutations,
  resetWorld,
  settle,
  still,
  valueResult,
} from '@gate/fixture';
import ValuesView from '@app/lib/views/ValuesView.svelte';
import {
  invalidateValueAnalysisForImage,
  removeFile,
  setFile,
  setValueAnalysisPending,
  setValueAnalysisSuccess,
  valueAnalysisByKey,
  valueAnalysisKey,
  valueAnalysisStateByKey,
} from '@app/lib/stores/ui';
import { createValueAnalysisRunner } from '@app/lib/views/values/value-analysis-runner.svelte';
import { createVideoScrubber } from '@app/lib/views/values/video-scrubber.svelte';

const file = (id = 'a') => ({ ...still(id), dataset: emptyDataset });

describe('values', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetWorld();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  finding(
    'F-V1',
    'a failing value analysis retries forever without any user action',
    async () => {
      const calls = queueOn(control.requestValueAnalysis);
      setFile(still('a'), emptyDataset);
      const view = mountView(ValuesView);
      await settle();
      expect(calls).toHaveLength(1);
      for (let i = 0; i < 3 && calls[i]; i++) {
        calls[i].d.reject(new Error('corrupt'));
        await settle();
      }
      const attempts = calls.length;
      view.close();
      return { correct: attempts === 1, observed: `attempts=${attempts}` };
    }
  );

  finding(
    'F-V2',
    'a value analysis finishing after its image was removed still lands',
    async () => {
      const calls = queueOn(control.requestValueAnalysis);
      setFile(still('a'), emptyDataset);
      const view = mountView(ValuesView);
      await settle();
      expect(calls).toHaveLength(1);
      removeFile('a');
      await settle();
      calls[0].d.resolve(valueResult(1));
      await settle();
      const keys = Object.keys(get(valueAnalysisByKey));
      view.close();
      return {
        correct: keys.length === 0,
        observed: `orphan keys=${JSON.stringify(keys)}`,
      };
    }
  );

  finding(
    'F-V3',
    'each Values scrub writes a new frame file that removal can never find',
    async () => {
      const calls = queueOn(control.extractVideoFrame);
      const scrubber = createVideoScrubber({
        getMaxDimension: () => 1000,
        onFrameExtracted: vi.fn(),
        updateVideoState: vi.fn(),
      });
      scrubber.syncFromVideoState({
        path: '/v.mp4',
        name: 'v.mp4',
        duration: 10,
        fps: 24,
        currentTime: 0,
      });
      scrubber.scheduleFrameExtract();
      await settle(251);
      calls[0].d.resolve({ path: '/cache/1.png', timestampUsed: 0 });
      await settle();
      scrubber.scheduleFrameExtract();
      await settle(251);
      expect(calls).toHaveLength(2);
      const ids = new Set(
        calls.map((c) => (c.args[0] as { frameId: string }).frameId)
      );
      scrubber.destroy();
      return {
        correct: ids.size === 1,
        observed: `distinct frame files for one bucket entry=${ids.size}`,
      };
    }
  );

  hold(
    'H-V5',
    'control: selecting a still on Values requests its study',
    async () => {
      const calls = queueOn(control.requestValueAnalysis);
      setFile(still('a'), emptyDataset);
      const view = mountView(ValuesView);
      await settle();
      expect(calls).toHaveLength(1);
      expect(calls[0].args[0]).toBe('/media/a.png');
      view.close();
    }
  );

  hold(
    'H-V1',
    'the store drops a completion whose token is stale, per key',
    () => {
      const stale = setValueAnalysisPending('a', 3, false);
      const live = setValueAnalysisPending('a', 3, false);
      setValueAnalysisSuccess('a', 3, false, valueResult(1) as never, stale);
      expect(
        get(valueAnalysisByKey)[valueAnalysisKey('a', 3, false)]
      ).toBeUndefined();
      setValueAnalysisSuccess('a', 3, false, valueResult(2) as never, live);
      expect(
        get(valueAnalysisByKey)[valueAnalysisKey('a', 3, false)]?.bucketMapData
      ).toEqual([2]);
    }
  );

  hold('H-V2', 'invalidation also voids in-flight tokens', () => {
    const token = setValueAnalysisPending('a', 3, false);
    invalidateValueAnalysisForImage('a');
    setValueAnalysisSuccess('a', 3, false, valueResult(1) as never, token);
    expect(
      get(valueAnalysisByKey)[valueAnalysisKey('a', 3, false)]
    ).toBeUndefined();
    expect(
      get(valueAnalysisStateByKey)[valueAnalysisKey('a', 3, false)]
    ).toBeUndefined();
  });

  hold(
    'H-V3',
    'the runner never reports a superseded request, in any completion order',
    async () => {
      for (const order of permutations([0, 1, 2])) {
        resetWorld();
        const calls = queueOn(control.requestValueAnalysis);
        const runner = createValueAnalysisRunner();
        for (const levels of [3, 4, 5])
          void runner.ensureAnalysis(file(), levels, false);
        await settle();
        for (const i of order) {
          calls[i].d.resolve(valueResult(i));
          await settle();
        }
        const stored = get(valueAnalysisByKey);
        expect(Object.keys(stored)).toEqual([valueAnalysisKey('a', 5, false)]);
        expect(stored[valueAnalysisKey('a', 5, false)].bucketMapData).toEqual([
          2,
        ]);
        expect(
          get(valueAnalysisStateByKey)[valueAnalysisKey('a', 3, false)]
        ).toBeUndefined();
        runner.cancelPending();
      }
    }
  );

  hold(
    'H-V4',
    'a cancelled request clears its pending state and writes nothing',
    async () => {
      const calls = queueOn(control.requestValueAnalysis);
      const runner = createValueAnalysisRunner();
      void runner.ensureAnalysis(file(), 3, false);
      await settle();
      runner.cancelPending();
      expect(
        get(valueAnalysisStateByKey)[valueAnalysisKey('a', 3, false)]
      ).toBeUndefined();
      calls[0].d.resolve(valueResult(1));
      await settle();
      expect(get(valueAnalysisByKey)).toEqual({});
    }
  );
});
