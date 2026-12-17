import { beforeEach, afterEach, describe, vi } from 'vitest';
import { flushSync } from 'svelte';
import { control, queueOn } from '@gate/control';
import {
  expect,
  finding,
  get,
  hold,
  mountView,
  permutations,
  rawNative,
  resetWorld,
  selection,
  settle,
  still,
  emptyDataset,
} from '@gate/fixture';
import BatchView from '@app/lib/views/BatchView.svelte';
import {
  appendFile,
  batchParams,
  requestMediaLoad,
  setFile,
} from '@app/lib/stores/ui';
import {
  multiAnalysisError,
  multiAnalysisResult,
  multiAnalysisState,
  pinnedImageIds,
  togglePin,
} from '@app/lib/stores/multi-analysis';
import { images } from '@app/lib/stores/image';
import { createBatchRunner } from '@app/lib/views/batch/batch-runner.svelte';

function seedImages(ids: string[]) {
  ids.forEach((id) => appendFile(still(id), emptyDataset));
}
function setupQueues() {
  const compose = queueOn<{
    path: string;
    width: number;
    height: number;
    gridCols: number;
    gridRows: number;
  }>(control.composeGrid);
  const native = queueOn<unknown>(control.tauriInvoke);
  return { compose, native };
}
const grid = (path: string) => ({
  path,
  width: 2,
  height: 2,
  gridCols: 2,
  gridRows: 1,
});

async function analyzedWith(pins: string[]) {
  seedImages(['a', 'b', 'c']);
  pins.forEach(togglePin);
  const q = setupQueues();
  const view = mountView(BatchView);
  await settle(1);
  (view.host.querySelector('.analyze-btn') as HTMLButtonElement).click();
  await settle();
  q.compose[0].d.resolve(grid('/cache/grid1.png'));
  await settle();
  q.native[0].d.resolve(rawNative(1));
  await settle();
  expect(get(multiAnalysisState)).toBe('ready');
  return { view, q };
}

describe('batch', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetWorld();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  finding(
    'F-B1',
    'pinning during a run lands the old pin set as a ready result',
    async () => {
      seedImages(['a', 'b', 'c']);
      ['a', 'b'].forEach(togglePin);
      const q = setupQueues();
      const view = mountView(BatchView);
      await settle(1);
      (view.host.querySelector('.analyze-btn') as HTMLButtonElement).click();
      await settle();
      togglePin('c'); // MediaBucket pin buttons stay live during the run
      flushSync();
      await settle();
      expect(q.compose).toHaveLength(1);
      q.compose[0].d.resolve(grid('/cache/grid1.png'));
      await settle();
      q.native[0]?.d.resolve(rawNative(1));
      await settle();
      const state = get(multiAnalysisState);
      view.close();
      return {
        correct: state === 'idle' && get(multiAnalysisResult) === null,
        observed: `state=${state}`,
      };
    }
  );

  finding(
    'F-B2',
    'leaving during a re-analysis strands the results page with dead controls',
    async () => {
      const { view, q } = await analyzedWith(['a', 'b']);
      batchParams.update((p) => ({ ...p, clusters: 60 }));
      await settle(401);
      expect(get(multiAnalysisState)).toBe('analyzing');
      view.close();
      const again = mountView(BatchView);
      await settle(1);
      const stateAfterReturn = get(multiAnalysisState);
      expect(get(multiAnalysisResult)).not.toBeNull();
      const before = q.native.length;
      batchParams.update((p) => ({ ...p, clusters: 70 }));
      await settle(401);
      const restarted = q.native.length > before;
      again.close();
      return {
        correct: restarted,
        observed: `state=${stateAfterReturn} restarted=${restarted}`,
      };
    }
  );

  finding(
    'F-B3',
    'a failed re-analysis shows no error on the results page',
    async () => {
      const { view, q } = await analyzedWith(['a', 'b']);
      batchParams.update((p) => ({ ...p, clusters: 60 }));
      await settle(401);
      q.native[1].d.reject(new Error('boom'));
      await settle();
      expect(get(multiAnalysisState)).toBe('error');
      const shown = view.host.textContent?.includes('boom') ?? false;
      const state = get(multiAnalysisState);
      const err = get(multiAnalysisError);
      view.close();
      return {
        correct: shown,
        observed: `state=${state} error=${err} shown=${shown}`,
      };
    }
  );

  finding(
    'F-B4',
    'params changed just before leaving are treated as analyzed on return',
    async () => {
      const { view, q } = await analyzedWith(['a', 'b']);
      batchParams.update((p) => ({ ...p, clusters: 60 }));
      await settle(100); // inside the 400 ms debounce
      view.close();
      expect(get(multiAnalysisResult)?.iterations).toBe(1);
      const before = q.native.length;
      const again = mountView(BatchView);
      await settle(1000);
      const reran = q.native.length > before;
      again.close();
      return {
        correct: reran,
        observed: `result is for k=45 while controls read k=60, reran=${reran}`,
      };
    }
  );

  finding(
    'F-B5',
    'adding an already pinned image through Add media unpins it',
    async () => {
      seedImages(['a', 'b']);
      ['a', 'b'].forEach(togglePin);
      control.openMediaFiles.mockResolvedValue([
        selection('a.png', '/media/a.png'),
      ]);
      const view = mountView(BatchView);
      await settle(1);
      requestMediaLoad();
      await settle();
      const stillPinned = get(pinnedImageIds).has('a');
      view.close();
      return { correct: stillPinned, observed: `a pinned=${stillPinned}` };
    }
  );

  finding(
    'F-B6',
    'a duplicate second file pins a ghost id and wipes the result',
    async () => {
      const { view } = await analyzedWith(['a', 'b']);
      control.openMediaFiles.mockResolvedValue([
        selection('n.png'),
        selection('a.png', '/media/a.png'),
      ]);
      requestMediaLoad();
      await settle();
      const ids = new Set(get(images).map((i) => i.id));
      const ghosts = [...get(pinnedImageIds)].filter((id) => !ids.has(id));
      view.close();
      return {
        correct: ghosts.length === 0,
        observed: `ghost pins=${ghosts.length}`,
      };
    }
  );

  hold(
    'H-B4',
    'control: a settings change on a live results page re-analyzes',
    async () => {
      const { view, q } = await analyzedWith(['a', 'b']);
      batchParams.update((p) => ({ ...p, clusters: 60 }));
      await settle(401);
      expect(q.native).toHaveLength(2);
      expect(get(multiAnalysisState)).toBe('analyzing');
      view.close();
    }
  );

  hold(
    'H-B1',
    'of two runs, in either completion order, only the newest can write',
    async () => {
      for (const order of permutations([0, 1])) {
        resetWorld();
        const q = setupQueues();
        const runner = createBatchRunner();
        void runner.analyze(['/a', '/b'], get(batchParams));
        void runner.analyze(['/a', '/c'], get(batchParams));
        await settle();
        for (const i of order) q.compose[i].d.resolve(grid(`/g${i}`));
        await settle();
        expect(q.native).toHaveLength(1);
        q.native[0].d.resolve(rawNative(2));
        await settle();
        expect(get(multiAnalysisResult)?.iterations).toBe(2);
        expect(get(multiAnalysisState)).toBe('ready');
      }
    }
  );

  hold('H-B2', 'a cancelled run never writes', async () => {
    const q = setupQueues();
    const runner = createBatchRunner();
    void runner.analyze(['/a', '/b'], get(batchParams));
    await settle();
    q.compose[0].d.resolve(grid('/g'));
    await settle();
    runner.cancel();
    q.native[0].d.resolve(rawNative(1));
    await settle();
    expect(get(multiAnalysisResult)).toBeNull();
    expect(get(multiAnalysisState)).toBe('idle');
  });

  hold(
    'H-B3',
    'removing a pinned image prunes the pin and resets the result',
    () => {
      seedImages(['a', 'b']);
      ['a', 'b'].forEach(togglePin);
      images.update((list) => list.filter((i) => i.id !== 'a'));
      expect([...get(pinnedImageIds)]).toEqual(['b']);
      expect(get(multiAnalysisResult)).toBeNull();
    }
  );
});
