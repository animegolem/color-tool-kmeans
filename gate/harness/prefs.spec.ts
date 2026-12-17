import { beforeEach, afterEach, describe, vi } from 'vitest';
import { control, deferred } from '@gate/control';
import { expect, finding, get, hold, resetWorld, settle } from '@gate/fixture';
import {
  params,
  resetAndHydratePreferences,
  hydrateFromPrefs,
} from '@app/lib/stores/ui';
import {
  createPrefsPersistence,
  DEFAULTS,
  type PrefsV1,
} from '@app/lib/stores/prefs';

describe('prefs', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    resetWorld();
    await settle(1000);
    control.disk.value = null;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  finding(
    'F-P1',
    'a reset is overwritten on disk by an edit made just before it',
    async () => {
      params.update((p) => ({ ...p, clusters: 60 }));
      await settle(100); // the 500 ms save is still waiting
      await resetAndHydratePreferences();
      await settle(1000);
      const screen = get(params).clusters;
      const disk = (control.disk.value as PrefsV1).analysis.clusters;
      return {
        correct: disk === screen,
        observed: `screen k=${screen}, disk k=${disk}`,
      };
    }
  );

  hold(
    'H-P1',
    'saves run one at a time, in issue order, and a failure does not block the next',
    async () => {
      const writes: ReturnType<typeof deferred>[] = [];
      let disk: unknown = null;
      let active = 0;
      let maxActive = 0;
      const persistence = createPrefsPersistence({
        id: 'tauri-store',
        read: async () => disk,
        write: async (p) => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          const d = deferred();
          writes.push(d);
          try {
            await d.promise;
            disk = JSON.parse(JSON.stringify(p));
          } finally {
            active -= 1;
          }
        },
      });
      const first = persistence.save({ exportScale: 3 } as Partial<PrefsV1>);
      const second = persistence.save({ exportDir: '/x' } as Partial<PrefsV1>);
      const third = persistence.save({ exportScale: 4 } as Partial<PrefsV1>);
      await settle();
      expect(writes).toHaveLength(1);
      writes[0].reject(new Error('disk full'));
      await expect(first).rejects.toThrow();
      await settle();
      writes[1].resolve(undefined);
      await second;
      await settle();
      writes[2].resolve(undefined);
      await third;
      expect(maxActive).toBe(1);
      expect((disk as PrefsV1).exportScale).toBe(4);
      expect((disk as PrefsV1).exportDir).toBe('/x');
    }
  );

  hold('H-P2', 'hydrating from disk writes nothing back', async () => {
    hydrateFromPrefs(DEFAULTS);
    await settle(1000);
    expect(control.disk.value).toBeNull();
  });
});
