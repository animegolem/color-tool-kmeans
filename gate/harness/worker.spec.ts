import { describe, vi } from 'vitest';
import { expect, hold, permutations } from '@gate/fixture';
import { analyzeBlobInWorker } from '@app/lib/compute/worker-client';

class FakeWorker {
  listeners: Record<string, ((e: unknown) => void)[]> = {
    message: [],
    error: [],
  };
  terminated = 0;
  posted = 0;
  postMessage() {
    this.posted += 1;
  }
  terminate() {
    this.terminated += 1;
  }
  addEventListener(t: string, l: (e: unknown) => void) {
    this.listeners[t].push(l);
  }
  removeEventListener(t: string, l: (e: unknown) => void) {
    this.listeners[t] = this.listeners[t].filter((x) => x !== l);
  }
  emit(t: string, e: unknown) {
    [...this.listeners[t]].forEach((l) => l(e));
  }
}
const OK = (id: string) => ({
  type: 'result',
  requestId: id,
  result: { tag: 1 },
});

describe('worker client', () => {
  hold(
    'H-W1',
    'abort, reply and crash, in any order, settle once and terminate once',
    async () => {
      for (const order of permutations(['abort', 'reply', 'crash'])) {
        const worker = new FakeWorker();
        const controller = new AbortController();
        let settled = 0;
        const run = analyzeBlobInWorker(
          new Blob(['x']),
          {} as never,
          { requestId: 'r', signal: controller.signal },
          () => worker as never
        ).then(
          () => {
            settled += 1;
          },
          () => {
            settled += 1;
          }
        );
        await vi.waitFor(() => expect(worker.posted).toBe(1));
        for (const ev of order) {
          if (ev === 'abort') controller.abort();
          if (ev === 'reply') worker.emit('message', { data: OK('r') });
          if (ev === 'crash') worker.emit('error', { message: 'boom' });
        }
        await run;
        expect(settled).toBe(1);
        expect(worker.terminated).toBe(1);
      }
    }
  );
});
