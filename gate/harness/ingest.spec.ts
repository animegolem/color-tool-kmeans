import { beforeEach, afterEach, describe, vi } from 'vitest';
import { flushSync } from 'svelte';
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
import App from '@app/App.svelte';
import {
  activeImageId,
  appendFile,
  images,
  libraryDrawerOpen,
  selectedFile,
  setVideoState,
  switchToFile,
  videoState,
  currentView,
} from '@app/lib/stores/ui';

type Win = { Event: typeof Event; File: typeof File };
const win = () => document.defaultView as unknown as Win;
function paste(bytes: string) {
  const file = new (win().File)([bytes], 'clip.png', { type: 'image/png' });
  const ev = new (win().Event)('paste', {
    bubbles: true,
    cancelable: true,
  }) as Event & { clipboardData?: unknown };
  Object.defineProperty(ev, 'clipboardData', {
    value: { items: [{ type: 'image/png', getAsFile: () => file }] },
  });
  window.dispatchEvent(ev);
  flushSync();
}
const saves = () => queueOn<void>(control.tauriInvoke);
const app = () => mountView(App, { runtimeTarget: tauriTarget });

async function twoPastes() {
  const calls = saves();
  const view = app();
  await settle();
  paste('first');
  await settle(5);
  paste('second');
  await settle(5);
  const saveCalls = calls.filter((c) => c.args[0] === 'save_file');
  expect(saveCalls).toHaveLength(2);
  const secondPath = (saveCalls[1].args[1] as { req: { path: string } }).req
    .path;
  saveCalls[1].d.resolve();
  await settle();
  saveCalls[0].d.resolve(); // the slower, earlier paste finishes last
  await settle();
  const activePath = get(selectedFile)?.path;
  view.close();
  return {
    correct: activePath === secondPath,
    observed: `pasted last=${secondPath.split('/').pop()}, active=${activePath?.split('/').pop()}`,
  };
}

async function clickDuringSave() {
  const calls = saves();
  appendFile(still('s'), emptyDataset);
  const view = app();
  await settle();
  paste('bytes');
  await settle(5);
  const save = calls.find((c) => c.args[0] === 'save_file');
  expect(save).toBeDefined();
  switchToFile('s'); // MediaBucket.svelte:31, the user's later choice
  expect(get(selectedFile)?.name).toBe('s.png');
  save!.d.resolve();
  await settle();
  const active = get(selectedFile)?.name;
  view.close();
  return {
    correct: active === 's.png',
    observed: `clicked s.png during the save, active after it=${active}`,
  };
}

describe('paste and global add media', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetWorld();
    currentView.set('settings');
  });
  afterEach(() => {
    vi.useRealTimers();
    currentView.set('home');
  });

  finding(
    'F-A1',
    'a paste takes the screen when its save ends, over a later paste or a still clicked meanwhile',
    async () => {
      const pastes = await twoPastes();
      resetWorld();
      currentView.set('settings');
      const click = await clickDuringSave();
      return {
        correct: pastes.correct && click.correct,
        observed: `${pastes.observed}; ${click.observed}`,
      };
    }
  );

  finding('F-A2', 'a failed paste tells the user nothing', async () => {
    const calls = saves();
    const view = app();
    await settle();
    const before = view.host.textContent ?? '';
    paste('bytes');
    await settle(5);
    const save = calls.find((c) => c.args[0] === 'save_file');
    expect(save).toBeDefined();
    save!.d.reject(new Error('disk full'));
    await settle();
    const after = view.host.textContent ?? '';
    view.close();
    return {
      correct: after !== before,
      observed: `save failed, page text changed=${after !== before}`,
    };
  });

  hold(
    'H-A1',
    'a pasted image becomes active only after its file is saved, and clears the open video',
    async () => {
      const calls = saves();
      setVideoState({
        path: '/media/v.mp4',
        name: 'v.mp4',
        duration: 10,
        fps: 24,
        currentTime: 0,
      });
      const view = app();
      await settle();
      paste('bytes');
      await settle(5);
      const save = calls.find((c) => c.args[0] === 'save_file');
      expect(save).toBeDefined();
      expect(get(images)).toHaveLength(0);
      save!.d.resolve();
      await settle();
      expect(get(images)).toHaveLength(1);
      expect(get(activeImageId)).toBe(get(images)[0].id);
      expect(get(videoState)).toBeNull();
      expect(get(libraryDrawerOpen)).toBe(true);
      view.close();
    }
  );

  hold(
    'H-A2',
    'control: Add media on Settings activates the first still and only appends the rest',
    async () => {
      control.openMediaFiles.mockResolvedValue([
        selection('v.mp4'),
        selection('a.png'),
        selection('b.png'),
      ]);
      queueOn(control.extractVideoFrame); // the video's thumbnail; the real call always returns a promise
      const view = app();
      await settle();
      (
        view.host.querySelector(
          'button[aria-label="Add media"]'
        ) as HTMLButtonElement
      ).click();
      await settle();
      expect(get(images).map((i) => i.name)).toEqual([
        'v.mp4',
        'a.png',
        'b.png',
      ]);
      expect(get(selectedFile)?.name).toBe('a.png');
      expect(get(libraryDrawerOpen)).toBe(true);
      view.close();
    }
  );
});
