import { vi } from 'vitest';

vi.mock('@app/lib/bridges/compute', async (orig) => {
  const { control } = await import('@gate/control');
  return {
    ...(await orig<object>()),
    getComputeBridge: () => ({ id: 'gate', analyze: control.analyze }),
  };
});
vi.mock('@app/lib/bridges/tauri', async () => {
  const { control } = await import('@gate/control');
  return {
    isTauriEnv: () => true,
    tauriInvoke: control.tauriInvoke,
    tauriDetectionInfo: () => ({}),
  };
});
vi.mock('@app/lib/bridges/log', () => ({ logEvent: vi.fn() }));
vi.mock('@app/lib/bridges/ffmpeg', () => ({
  getFfmpegVersion: vi.fn(async () => 'gate'),
}));
vi.mock('@app/lib/bridges/compose', async () => {
  const { control } = await import('@gate/control');
  return { composeGrid: control.composeGrid };
});
vi.mock('@app/lib/bridges/video', async () => {
  const { control } = await import('@gate/control');
  return {
    extractVideoFrame: control.extractVideoFrame,
    extractVideoStrip: control.extractVideoStrip,
    probeVideo: control.probeVideo,
  };
});
vi.mock('@app/lib/bridges/value-analysis', async () => {
  const { control } = await import('@gate/control');
  return { requestValueAnalysis: control.requestValueAnalysis };
});
vi.mock('@app/lib/bridges/fs', async (orig) => {
  const { control } = await import('@gate/control');
  return {
    ...(await orig<object>()),
    getFsBridge: () => ({ id: 'gate', openMediaFiles: control.openMediaFiles }),
  };
});
vi.mock('@app/lib/bridges/preferences', async (orig) => {
  const { control } = await import('@gate/control');
  const adapter = {
    id: 'tauri-store',
    read: async () => control.disk.value,
    write: async (p: unknown) => {
      control.disk.value = JSON.parse(JSON.stringify(p));
    },
  };
  return { ...(await orig<object>()), getPreferenceAdapter: () => adapter };
});
vi.mock('@app/lib/services/drag-drop', () => ({
  setupTauriDragDrop: vi.fn(async () => null),
}));
vi.mock('@tauri-apps/api/core', async (orig) => ({
  ...(await orig<object>()),
  convertFileSrc: (p: string) => `asset://${p}`,
  invoke: vi.fn(),
}));
vi.mock('@tauri-apps/api/path', () => ({
  appLocalDataDir: async () => '/data',
  appCacheDir: async () => '/cache',
  join: async (...parts: string[]) => parts.join('/'),
}));

const quiet = () => undefined;
console.info = quiet;
console.debug = quiet;
console.log = quiet;
console.warn = quiet;
console.error = quiet;
