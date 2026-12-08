// The film strip: one thin slice of each of SHOTS moments. It is made coarse first, so the whole film shows early and
// then sharpens, and it is remembered between visits.
import type { Tools } from '../job-runner/runner.ts';

export const SHOTS = 160;
export const SHOT_WIDTH = 8;
export const HEIGHT = 72;
const REELS = 2; // Copies of the film reading at once. Coarse-first order seeks further, and a second reader wins that back.
const KEEP = 20; // Films remembered. The oldest go first.
const SAVE_EVERY = 40;

/** tiles holds each shot in its own place, and have says which are there. */
export type Strip = { tiles: OffscreenCanvas; have: boolean[]; done: number };

/** 0, 80, 40, 120, 20 ...: each pass fills the middles of the gaps the last one left. */
export const order = Array.from({ length: SHOTS }, (_, i) => i).sort(
  (a, b) => spread(a) - spread(b) || a - b
);
function spread(i: number) {
  let out = 0;
  for (let rest = i / SHOTS, half = 0.5, n = 0; n < 12; n += 1, half /= 2) {
    if ((rest *= 2) >= 1) {
      out += 2 ** n;
      rest -= 1;
    }
  }
  return out;
}

/** Draws the strip. A shot that is not there yet is filled from the nearest one that is. */
export function drawStrip(
  to: CanvasRenderingContext2D,
  { tiles, have }: Strip
) {
  to.clearRect(0, 0, SHOTS * SHOT_WIDTH, HEIGHT);
  for (let i = 0; i < SHOTS; i += 1) {
    let from = -1;
    for (let d = 0; d < SHOTS && from < 0; d += 1)
      from = have[i - d] ? i - d : have[i + d] ? i + d : -1;
    if (from >= 0)
      to.drawImage(
        tiles,
        from * SHOT_WIDTH,
        0,
        SHOT_WIDTH,
        HEIGHT,
        i * SHOT_WIDTH,
        0,
        SHOT_WIDTH,
        HEIGHT
      );
  }
}

// What is remembered. If the browser will not store things, strips are simply made again.
type Kept = { id: string; png: Blob; have: boolean[]; at: number };
const ask = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
let shelf: Promise<IDBDatabase> | null = null;
function strips(mode: IDBTransactionMode) {
  shelf ??= new Promise((resolve, reject) => {
    const opening = indexedDB.open('color-tool-strips', 1);
    opening.onupgradeneeded = () =>
      opening.result.createObjectStore('strips', { keyPath: 'id' });
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  return shelf.then((db) =>
    db.transaction('strips', mode).objectStore('strips')
  );
}
const keyFor = (film: string) => `${film}/${SHOTS}x${SHOT_WIDTH}x${HEIGHT}`;

async function recall(film: string): Promise<Strip | null> {
  try {
    const kept = (await ask((await strips('readonly')).get(keyFor(film)))) as
      | Kept
      | undefined;
    if (!kept || kept.have.length !== SHOTS) return null;
    const tiles = new OffscreenCanvas(SHOTS * SHOT_WIDTH, HEIGHT);
    tiles.getContext('2d')!.drawImage(await createImageBitmap(kept.png), 0, 0);
    return { tiles, have: kept.have, done: kept.have.filter(Boolean).length };
  } catch (error) {
    console.warn('strips cannot be remembered here', error);
    return null;
  }
}
async function remember(film: string, strip: Strip) {
  try {
    const have = [...strip.have]; // before the picture, so it never claims a shot the picture lacks
    const png = await strip.tiles.convertToBlob();
    const store = await strips('readwrite');
    await ask(
      store.put({ id: keyFor(film), png, have, at: Date.now() } satisfies Kept)
    );
    const all = (await ask(store.getAll())) as Kept[];
    for (const old of all.sort((a, b) => b.at - a.at).slice(KEEP))
      store.delete(old.id);
  } catch (error) {
    console.warn('strips cannot be remembered here', error);
  }
}

const stopped = () => new DOMException('stopped', 'AbortError');
function event(on: HTMLVideoElement, name: string, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) return reject(stopped());
    const clean = () => {
      on.removeEventListener(name, done);
      on.removeEventListener('error', failed);
      signal.removeEventListener('abort', halt);
    };
    const done = () => (clean(), resolve());
    const failed = () => (
      clean(),
      reject(new Error(on.error?.message || 'the film would not open'))
    );
    const halt = () => (clean(), reject(stopped()));
    on.addEventListener(name, done);
    on.addEventListener('error', failed);
    signal.addEventListener('abort', halt);
  });
}

/** film is what the film is, whatever address it has today. */
export type StripInput = { src: string; film: string };
export async function makeStrip({
  input,
  signal,
  saved,
  save,
}: Tools<unknown>): Promise<Strip> {
  const { src, film } = input as StripInput;
  const strip: Strip = (saved as Strip | undefined) ??
    (await recall(film)) ?? {
      tiles: new OffscreenCanvas(SHOTS * SHOT_WIDTH, HEIGHT),
      have: Array<boolean>(SHOTS).fill(false),
      done: 0,
    };
  if (strip.done === SHOTS) return strip;
  const draw = strip.tiles.getContext('2d')!;
  const left = order.filter((i) => !strip.have[i]);
  const reels: HTMLVideoElement[] = [];
  const read = async () => {
    const reel = document.createElement('video');
    reels.push(reel);
    reel.muted = true;
    reel.preload = 'auto';
    const opened = event(reel, 'loadeddata', signal);
    reel.src = src;
    await opened;
    for (let i = left.shift(); i !== undefined; i = left.shift()) {
      const sought = event(reel, 'seeked', signal);
      reel.currentTime = ((i + 0.5) / SHOTS) * reel.duration;
      await sought;
      draw.drawImage(reel, i * SHOT_WIDTH, 0, SHOT_WIDTH, HEIGHT);
      strip.have[i] = true;
      strip.done += 1;
      save(strip);
      if (strip.done % SAVE_EVERY === 0 && strip.done < SHOTS)
        void remember(film, strip);
    }
  };
  try {
    await Promise.all(Array.from({ length: REELS }, read));
  } finally {
    for (const reel of reels) {
      reel.removeAttribute('src'); // lets go of the decoder
      reel.load();
    }
    if (strip.done > 0) void remember(film, strip);
  }
  return strip;
}
