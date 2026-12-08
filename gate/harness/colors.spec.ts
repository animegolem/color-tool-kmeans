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
  rawVideo,
  resetWorld,
  result,
  selection,
  settle,
  still,
  tauriTarget,
} from '@gate/fixture';
import HomeView from '@app/lib/views/HomeView.svelte';
import ExportsView from '@app/lib/views/ExportsView.svelte';
import {
  activeImageId,
  analysisById,
  analysisState,
  appendFile,
  images,
  cacheVideoState,
  params,
  requestMediaLoad,
  resetAnalysisPending,
  setAnalysisError,
  setAnalysisPending,
  setAnalysisSuccess,
  setFile,
  switchToVideo,
} from '@app/lib/stores/ui';
import { setActivePath } from '@app/lib/services/active-image';
import { createAnalysisRunner } from '@app/lib/views/home/analysis-runner.svelte';
import { createColorsExportRunner } from '@app/lib/views/exports/colors-export-runner.svelte';
import { deferred } from '@gate/control';

const home = () => mountView(HomeView, { runtimeTarget: tauriTarget });
const selected = (e: ReturnType<typeof still>) => ({
  ...e,
  dataset: emptyDataset,
});

describe('colors', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetWorld();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  finding(
    'F-C1',
    'adding several files can leave the first one never analyzed',
    async () => {
      const calls = queueOn(control.analyze);
      control.openMediaFiles.mockResolvedValue([
        selection('a.png'),
        selection('b.png'),
      ]);
      const view = home();
      await settle();
      requestMediaLoad();
      await settle();
      await settle(1000);
      expect(control.openMediaFiles).toHaveBeenCalledTimes(1);
      expect(get(images)).toHaveLength(2);
      expect(get(activeImageId)).not.toBeNull();
      const paths = calls.map((c) => (c.args[0] as { path: string }).path);
      view.close();
      return {
        correct: paths.includes('/media/a.png'),
        observed: `analyzed=${JSON.stringify(paths)}`,
      };
    }
  );

  finding(
    'F-C2',
    'a parameter changed just before leaving is treated as analyzed on return',
    async () => {
      const calls = queueOn(control.analyze);
      const view = home();
      setFile(still('a'), emptyDataset);
      await settle(401);
      expect(calls).toHaveLength(1);
      calls[0].d.resolve(result(45));
      await settle();
      expect(get(analysisById).a?.iterations).toBe(45);
      params.update((p) => ({ ...p, clusters: 60 }));
      await settle(100); // inside the 400 ms debounce
      view.close();
      const again = home();
      await settle(1000);
      const reran = calls.length > 1;
      const shown = get(analysisById).a?.iterations;
      again.close();
      return {
        correct: reran,
        observed: `shown result k=${shown} while controls read k=60, reran=${reran}`,
      };
    }
  );

  finding(
    'F-C3',
    'an unowned Exports completion makes Home drop its newer result',
    async () => {
      const calls = queueOn(control.analyze);
      setFile(still('a'), emptyDataset);
      setActivePath('/media/a.png');
      const exportsView = mountView(ExportsView);
      await settle();
      expect(calls).toHaveLength(1);
      exportsView.close();
      params.update((p) => ({ ...p, clusters: 60 }));
      const view = home();
      await settle(401);
      expect(calls).toHaveLength(2);
      calls[0].d.resolve(result(45));
      await settle();
      calls[1].d.resolve(result(60));
      await settle();
      const stored = get(analysisById).a?.iterations;
      view.close();
      return {
        correct: stored === 60,
        observed: `stored k=${stored}, expected 60`,
      };
    }
  );

  finding(
    'F-C4',
    'Exports analyzes the global active path, not the selected file',
    async () => {
      const calls = queueOn(control.analyze);
      const view = home();
      setFile(still('a'), emptyDataset);
      appendFile(rawVideo('v'), emptyDataset);
      cacheVideoState('/media/v.mp4', {
        duration: 10,
        fps: 24,
        currentTime: 0,
        stripPath: null,
        stripId: null,
        posterPath: '/cache/poster.png',
        frameId: 'f1',
      });
      await settle(50); // still inside a's 400 ms debounce
      switchToVideo('v');
      await settle(151);
      view.close();
      const exportsView = mountView(ExportsView);
      await settle();
      expect(calls).toHaveLength(1);
      const path = (calls[0].args[0] as { path: string }).path;
      exportsView.close();
      return {
        correct: path === '/media/a.png',
        observed: `selected a.png, analyzed ${path}`,
      };
    }
  );

  finding(
    'F-C5',
    'a failing Exports analysis retries forever without any user action',
    async () => {
      const calls = queueOn(control.analyze);
      setFile(still('a'), emptyDataset);
      setActivePath('/media/a.png');
      const view = mountView(ExportsView);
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

  hold('H-C4', 'control: adding one file on Colors analyzes it', async () => {
    const calls = queueOn(control.analyze);
    control.openMediaFiles.mockResolvedValue([selection('a.png')]);
    const view = home();
    await settle();
    requestMediaLoad();
    await settle();
    await settle(1000);
    expect(calls.map((c) => (c.args[0] as { path: string }).path)).toEqual([
      '/media/a.png',
    ]);
    view.close();
  });

  hold(
    'H-C5',
    'control: a real settings change on Colors analyzes again',
    async () => {
      const calls = queueOn(control.analyze);
      const view = home();
      setFile(still('a'), emptyDataset);
      await settle(401);
      calls[0].d.resolve(result(45));
      await settle();
      params.update((p) => ({ ...p, clusters: 60 }));
      await settle(401);
      expect(calls).toHaveLength(2);
      view.close();
    }
  );

  hold('H-C1', 'the store drops a completion whose token is stale', () => {
    const first = setAnalysisPending();
    const second = setAnalysisPending();
    setAnalysisSuccess(result(1), 'a', first);
    expect(get(analysisById).a).toBeUndefined();
    expect(get(analysisState)).toBe('pending');
    setAnalysisError('late', first);
    expect(get(analysisState)).toBe('pending');
    resetAnalysisPending(first);
    expect(get(analysisState)).toBe('pending');
    setAnalysisSuccess(result(2), 'a', second);
    expect(get(analysisById).a?.iterations).toBe(2);
    expect(get(analysisState)).toBe('ready');
  });

  hold(
    'H-C2',
    'the runner never reports a superseded run, in any completion order',
    async () => {
      for (const order of permutations([0, 1, 2])) {
        resetWorld();
        const calls = queueOn(control.analyze);
        const success = vi.fn();
        const runner = createAnalysisRunner({
          setAnalysisPending,
          setAnalysisSuccess: success,
          setAnalysisError,
          recordDevEvent: vi.fn(),
        });
        const file = selected(still('a'));
        for (const clusters of [10, 20, 30]) {
          runner.scheduleAnalysisWith(
            file,
            { ...get(params), clusters },
            'idle'
          );
          await settle(401);
        }
        expect(calls).toHaveLength(3);
        for (const i of order) {
          calls[i].d.resolve(result(i));
          await settle();
        }
        expect(success).toHaveBeenCalledTimes(1);
        expect(success.mock.calls[0][0].iterations).toBe(2);
        runner.cancelPending();
      }
    }
  );

  hold(
    'H-E1',
    'a save started during another save is ignored, and the lock always releases',
    async () => {
      const runner = createColorsExportRunner({} as never);
      const first = deferred();
      const a = vi.fn(() => first.promise);
      const b = vi.fn(async () => undefined);
      const running = runner.performSave(a);
      await runner.performSave(b);
      expect(b).not.toHaveBeenCalled();
      first.reject(new Error('disk full'));
      await running;
      await runner.performSave(b);
      expect(b).toHaveBeenCalledTimes(1);
    }
  );

  hold(
    'H-C3',
    'a cancelled run leaves no pending state and writes nothing',
    async () => {
      const calls = queueOn(control.analyze);
      const runner = createAnalysisRunner({
        setAnalysisPending,
        setAnalysisSuccess,
        setAnalysisError,
        recordDevEvent: vi.fn(),
      });
      runner.scheduleAnalysisWith(selected(still('a')), get(params), 'idle');
      await settle(401);
      expect(get(analysisState)).toBe('pending');
      runner.cancelPending();
      expect(get(analysisState)).toBe('idle');
      expect((calls[0].args[2] as { signal: AbortSignal }).signal.aborted).toBe(
        true
      );
      calls[0].d.resolve(result(1));
      await settle();
      expect(get(analysisById).a).toBeUndefined();
      expect(runner.spinnerVisible).toBe(false);
    }
  );
});
