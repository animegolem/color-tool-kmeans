// Every native or OS boundary is a function the test controls, so the test (never the wall clock)
// chooses when each await resumes and in what order.
import { vi } from 'vitest';

export const control = {
  analyze: vi.fn(),
  requestValueAnalysis: vi.fn(),
  composeGrid: vi.fn(),
  tauriInvoke: vi.fn(),
  extractVideoFrame: vi.fn(),
  extractVideoStrip: vi.fn(),
  probeVideo: vi.fn(),
  openMediaFiles: vi.fn(),
  disk: { value: null as unknown },
};

export function deferred<T = unknown>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** A mock whose every call returns a fresh deferred, kept in call order. */
export function queueOn<T = unknown>(mock: ReturnType<typeof vi.fn>) {
  const calls: { args: unknown[]; d: ReturnType<typeof deferred<T>> }[] = [];
  mock.mockImplementation((...args: unknown[]) => {
    const d = deferred<T>();
    calls.push({ args, d });
    return d.promise;
  });
  return calls;
}
