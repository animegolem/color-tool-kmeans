// A private DOM, so component $effects run for real. Timers stay global so vi.useFakeTimers owns them.
import { Window } from 'happy-dom';

const win = new Window({ url: 'http://localhost/' }) as unknown as Record<
  string,
  unknown
>;
const skip = new Set([
  'setTimeout',
  'clearTimeout',
  'setInterval',
  'clearInterval',
  'setImmediate',
  'clearImmediate',
  'queueMicrotask',
  'Date',
  'performance',
  'console',
  'process',
  'URL',
  'Blob',
  'File',
  'AbortController',
  'AbortSignal',
  'Event',
  'EventTarget',
  'crypto',
  'fetch',
  'Headers',
  'Request',
  'Response',
  'FormData',
  'globalThis',
  'global',
  'undefined',
  'NaN',
  'Infinity',
]);
for (const key of Object.getOwnPropertyNames(win)) {
  if (skip.has(key) || key in globalThis) continue;
  try {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: win[key],
    });
  } catch {
    // read-only host property: the Node value stands
  }
}
const define = (values: Record<string, unknown>) => {
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value,
    });
  }
};
define({
  window: globalThis,
  document: win.document,
  navigator: win.navigator,
  // One frame is 16 ms, so a component that loops on frames (App's stall monitor) cannot spin fake timers.
  requestAnimationFrame: (cb: (t: number) => void) =>
    setTimeout(() => cb(0), 16) as unknown as number,
  cancelAnimationFrame: (h: number) =>
    clearTimeout(h as unknown as ReturnType<typeof setTimeout>),
  matchMedia: () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }),
});
for (const name of [
  'addEventListener',
  'removeEventListener',
  'dispatchEvent',
] as const) {
  (globalThis as Record<string, unknown>)[name] = (
    win[name] as (...a: unknown[]) => unknown
  ).bind(win);
}
