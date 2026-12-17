// The picture's hands. source.ts decides; this decodes, asks the Job Runner for palettes, and keeps the pixels.
// Every decode is owned by its picture number: a newer picture stops it, and a late answer is dropped by source.ts.
import { createRunner, type View } from '../job-runner/runner.ts';
import {
  assert,
  start,
  step,
  type Event,
  type Facts,
  type Settings,
} from './source.ts';
import type { Cluster } from './palette.worker.ts';
import wasmUrl from '../../color-core-wasm/pkg-web/color_core_wasm_bg.wasm?url';

export type Picture = {
  pic: number;
  name: string;
  bitmap: ImageBitmap;
  pixels: Uint8Array;
  width: number;
  height: number;
};
export type Palette = {
  pic: number;
  setv: number;
  clusters: Cluster[];
  samples: number;
  ms: number;
};
export type Snapshot = {
  facts: Facts;
  picture: Picture | null;
  /** The name of the picture being opened while another is on screen, or the first one. */
  opening: string | null;
  failed: { name: string; why: string } | null;
  palette: View;
};

type Input = {
  pic: number;
  setv: number;
  settings: Settings;
  pixels: Uint8Array;
};
// Compiled once, on first use. A failed fetch is not kept, so Retry fetches again.
let wasm: Promise<WebAssembly.Module> | null = null;
const compiled = () =>
  (wasm ??= WebAssembly.compileStreaming(fetch(wasmUrl)).catch(
    (e) => ((wasm = null), Promise.reject(e))
  ));
/** A decode that has not answered by then has failed. */
const DECODE_LIMIT_MS = 30_000;
const stopped = () => new DOMException('stopped', 'AbortError');

/** One worker for one job. Ending it is how the job stops, so it stops at once. */
function inWorker<T>(
  make: () => Worker,
  message: object,
  signal: AbortSignal,
  transfer: Transferable[] = []
) {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) return reject(stopped());
    const worker = make();
    let over = false;
    const end = (how: () => void) => {
      if (over) return;
      over = true;
      worker.terminate();
      how();
    };
    worker.onmessage = ({ data }) =>
      end(() =>
        'error' in data ? reject(new Error(data.error)) : resolve(data as T)
      );
    worker.onerror = (event) =>
      end(() => reject(new Error(event.message || 'the worker crashed')));
    signal.addEventListener('abort', () => end(() => reject(stopped())));
    worker.postMessage(message, transfer);
  });
}
const paletteWorker = () =>
  new Worker(new URL('./palette.worker.ts', import.meta.url), {
    type: 'module',
  });
const decodeWorker = () =>
  new Worker(new URL('./decode.worker.ts', import.meta.url), {
    type: 'module',
  });

export function createPicture() {
  let facts = start();
  const pictures = new Map<number, Picture>();
  const files = new Map<number, File>();
  const decodes = new Map<number, AbortController>();
  const runner = createRunner({
    studies: [{ name: 'palette', page: 'colors', rank: 1 }],
    seats: 1,
    leave: 'pause',
    page: 'colors',
    limitMs: 60_000,
    stopMs: 1000,
    work: {
      palette: async ({ input, signal }) => {
        const { pic, setv, settings, pixels } = input as Input;
        const message = { wasm: await compiled(), pixels, settings };
        const got = await inWorker<Omit<Palette, 'pic' | 'setv'>>(
          paletteWorker,
          message,
          signal
        );
        return { pic, setv, ...got } satisfies Palette;
      },
    },
  });

  let snapshot = $state.raw<Snapshot>(look());
  const listeners = new Set<(now: Snapshot) => void>();
  const tell = () => {
    snapshot = look();
    for (const listener of [...listeners]) listener(snapshot);
  };
  runner.subscribe(tell);

  function look(): Snapshot {
    const failed = facts.failed
      ? { name: files.get(facts.failed.pic)?.name ?? '', why: facts.failed.why }
      : null;
    return {
      facts,
      picture: pictures.get(facts.shown) ?? null,
      opening: facts.opening ? (files.get(facts.opening)?.name ?? '') : null,
      failed,
      palette: runner.view('palette'),
    };
  }

  function apply(event: Event) {
    const out = step(facts, event);
    facts = out.facts;
    for (const order of out.orders) {
      if (order.type === 'decode') decode(order.pic);
      else if (order.type === 'drop') drop(order.pic);
      else if (order.type === 'close') runner.close();
      else {
        const picture = pictures.get(order.pic);
        assert(picture !== undefined, `no pixels for picture ${order.pic}`);
        runner.ask('palette', {
          ...order,
          pixels: picture.pixels,
        } satisfies Input);
      }
    }
    tell();
  }

  function decode(pic: number) {
    const file = files.get(pic);
    assert(file !== undefined, `no file for picture ${pic}`);
    const abort = new AbortController();
    decodes.set(pic, abort);
    const late = setTimeout(() => {
      // Too slow counts as unreadable, so a decode can never leave the picture opening forever.
      if (decodes.get(pic) !== abort) return;
      abort.abort();
      decodes.delete(pic);
      apply({
        type: 'unreadable',
        pic,
        why: `took longer than ${DECODE_LIMIT_MS / 1000} s`,
      });
    }, DECODE_LIMIT_MS);
    type Answer = {
      decoded?: Omit<Picture, 'pic' | 'name'>;
      unreadable?: string;
    };
    inWorker<Answer>(decodeWorker, { file }, abort.signal).then(
      (answer) => {
        clearTimeout(late);
        decodes.delete(pic);
        if (answer.decoded) {
          pictures.set(pic, { pic, name: file.name, ...answer.decoded });
          apply({ type: 'decoded', pic });
        } else
          apply({
            type: 'unreadable',
            pic,
            why: answer.unreadable ?? 'unreadable',
          });
      },
      (error: Error) => {
        clearTimeout(late);
        decodes.delete(pic);
        if (error.name !== 'AbortError')
          apply({ type: 'unreadable', pic, why: error.message });
      }
    );
  }

  function drop(pic: number) {
    decodes.get(pic)?.abort();
    decodes.delete(pic);
    pictures.get(pic)?.bitmap.close();
    pictures.delete(pic);
    if (pic !== facts.failed?.pic) files.delete(pic);
  }

  return {
    get now() {
      return snapshot;
    },
    /** Open a picture. Of several files, the first picture among them; the library comes in a later slice. */
    open(list: Iterable<File>) {
      const file =
        [...list].find((f) => f.type.startsWith('image/')) ?? [...list][0];
      if (!file) return;
      if (facts.failed) files.delete(facts.failed.pic); // its name was kept only to say what failed
      files.set(facts.opens + 1, file);
      apply({ type: 'open' });
    },
    set: (settings: Settings) => apply({ type: 'set', settings }),
    retry: () => runner.retry('palette'),
    /** Hear every change, after it has happened. */
    listen(listener: (now: Snapshot) => void) {
      listeners.add(listener);
      listener(snapshot);
      return () => void listeners.delete(listener);
    },
  };
}
export type PictureStore = ReturnType<typeof createPicture>;
