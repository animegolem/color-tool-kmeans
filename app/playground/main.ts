// A playground for the Job Runner: real film, real palette math, and switches for the choices that are felt, not argued.
// Not the app's design.
import { createRunner, type Tools, type View } from '../job-runner/runner.ts';

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const film = $<HTMLVideoElement>('film');
const scrub = $<HTMLInputElement>('scrub');
const colours = $<HTMLInputElement>('colours');
const levels = $<HTMLInputElement>('levels');
const dim = $<HTMLInputElement>('dim');
const dimmer = $<HTMLSelectElement>('dimmer');
const patience = $<HTMLInputElement>('patience');
const slow = $<HTMLSelectElement>('slow');
const trouble = $<HTMLSelectElement>('trouble');
const SEATS = 2;
const SHOTS = 160;
const wasm = WebAssembly.compileStreaming(
  fetch('/color-core-wasm/pkg-web/color_core_wasm_bg.wasm')
);

// Film positions. Only the newest one is worth seeking to, so a fast scrub never queues seeks.
let target: number | null = null;
function seek(t: number) {
  target = t;
  if (!film.seeking) film.currentTime = t;
}
film.addEventListener('seeked', () => {
  if (target !== null && Math.abs(film.currentTime - target) > 0.001)
    film.currentTime = target;
});

const stopped = () => new DOMException('stopped', 'AbortError');
function until(
  on: EventTarget,
  name: string,
  ready: () => boolean,
  signal: AbortSignal
) {
  return new Promise<void>((resolve, reject) => {
    const check = () =>
      ready() && (on.removeEventListener(name, check), resolve());
    on.addEventListener(name, check);
    signal.addEventListener(
      'abort',
      () => (on.removeEventListener(name, check), reject(stopped()))
    );
    check();
  });
}
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => (clearTimeout(timer), reject(stopped()))
    );
  });

const pad = new OffscreenCanvas(1, 1).getContext('2d', {
  willReadFrequently: true,
})!;
function grab(video: HTMLVideoElement, width: number) {
  const height = Math.round((width * video.videoHeight) / video.videoWidth);
  Object.assign(pad.canvas, { width, height });
  pad.drawImage(video, 0, 0, width, height);
  return { width, height, rgba: pad.getImageData(0, 0, width, height).data };
}

let workers = 0;
let mostWorkers = 0;
/** One worker for one job. Ending the worker is how a job is stopped, so it stops at once. */
function inWorker(message: object, signal: AbortSignal) {
  return new Promise<{ ok: unknown; ms: number; samples?: number }>(
    (resolve, reject) => {
      const worker = new Worker('/app/playground/palette.worker.ts', {
        type: 'module',
      });
      mostWorkers = Math.max(mostWorkers, (workers += 1));
      let over = false;
      const end = (how: () => void) => {
        if (over) return;
        over = true;
        workers -= 1;
        worker.terminate();
        how();
      };
      worker.onmessage = ({ data }) =>
        end(() =>
          'error' in data ? reject(new Error(data.error)) : resolve(data)
        );
      worker.onerror = (event) =>
        end(() => reject(new Error(event.message || 'the worker crashed')));
      signal.addEventListener('abort', () => end(() => reject(stopped())));
      worker.postMessage(message);
    }
  );
}

type Moment = { t: number; n: number; asked: number };
async function misbehave(signal: AbortSignal) {
  await pause(Number(slow.value), signal);
  if (trouble.value === 'always') throw new Error('I was told to fail');
  if (trouble.value === 'once') {
    trouble.value = 'never';
    throw new Error('I was told to fail once');
  }
}
async function study(
  kind: 'palette' | 'notan',
  { input, signal }: Tools<unknown>
) {
  const { t, n, asked } = input as Moment;
  await until(
    film,
    'seeked',
    () =>
      !film.seeking &&
      film.readyState >= 2 &&
      Math.abs(film.currentTime - t) < 0.001,
    signal
  );
  const frame = grab(
    film,
    kind === 'palette' ? Math.min(film.videoWidth, 2200) : 480
  );
  await misbehave(signal);
  const message =
    kind === 'palette'
      ? { kind, frame, k: n, wasm: await wasm }
      : { kind, frame, levels: n };
  const { ok, ms, samples } = await inWorker(message, signal);
  return { t, n, result: ok, ms, samples, waited: performance.now() - asked };
}

// The strip is made in pieces that are kept, so pausing it loses nothing. It has its own quiet copy of the film.
const reel = document.createElement('video');
reel.muted = true;
reel.preload = 'auto';
type Strip = { canvas: OffscreenCanvas; done: number; src: string };
async function strip({ input, signal, saved, save }: Tools<unknown>) {
  const { src } = input as { src: string };
  const made = (saved as Strip | undefined) ?? {
    canvas: new OffscreenCanvas(SHOTS * 8, 72),
    done: 0,
    src,
  };
  const draw = made.canvas.getContext('2d')!;
  if (reel.src !== src) reel.src = src;
  await until(reel, 'loadeddata', () => reel.readyState >= 2, signal);
  for (let i = made.done; i < SHOTS; i += 1) {
    const at = ((i + 0.5) / SHOTS) * reel.duration;
    reel.currentTime = at;
    await until(
      reel,
      'seeked',
      () => !reel.seeking && Math.abs(reel.currentTime - at) < 0.001,
      signal
    );
    draw.drawImage(reel, i * 8, 0, 8, 72);
    made.done = i + 1;
    save(made);
  }
  return made;
}

const runner = createRunner({
  studies: [
    { name: 'palette', page: 'colors', rank: 1 },
    { name: 'notan', page: 'values', rank: 2 },
    { name: 'strip', page: 'colors', rank: 3 },
  ],
  seats: SEATS,
  leave: 'pause',
  page: 'colors',
  work: {
    palette: (tools) => study('palette', tools),
    notan: (tools) => study('notan', tools),
    strip,
  },
  limitMs: 120_000,
  stopMs: 1000,
});

const ask = (name: 'palette' | 'notan') => {
  const t = Number(scrub.value);
  runner.ask(name, {
    t,
    n: Number((name === 'palette' ? colours : levels).value),
    asked: performance.now(),
  });
};
const moved = () => {
  seek(Number(scrub.value));
  ask('palette');
  ask('notan');
};

function paint() {
  const { page, running } = runner.facts();
  const views = Object.fromEntries(
    ['palette', 'notan', 'strip'].map((name) => [name, runner.view(name)])
  ) as Record<string, View>;
  document.body.dataset.page = page;
  for (const [name, view] of Object.entries(views)) {
    const box = $(name);
    box.dataset.status = view.status;
    const faint =
      view.old || (view.status !== 'ready' && view.pieces === undefined);
    const left = 1 - Number(dim.value) / 100;
    box.style.opacity = faint && dimmer.value === 'fade' ? String(left) : '1';
    box.style.filter =
      faint && dimmer.value === 'darken' ? `brightness(${left})` : 'none';
    // Wait a little before dimming, and come back at once, so a quick result never flickers.
    box.style.transition = faint
      ? `opacity 200ms ${patience.value}ms, filter 200ms ${patience.value}ms`
      : 'none';
    const note = $(`${name}-note`);
    note.textContent =
      view.status === 'failed'
        ? `It failed twice: ${(view.error as Error).message}. `
        : '';
    if (view.status === 'failed') {
      const button = Object.assign(document.createElement('button'), {
        textContent: 'Retry',
        onclick: () => runner.retry(name),
      });
      note.append(button);
    }
  }
  const palette = views.palette.value as
    | {
        t: number;
        n: number;
        result: { share: number; rgb: { r: number; g: number; b: number } }[];
        ms: number;
        waited: number;
      }
    | undefined;
  if (palette && $('palette').dataset.key !== `${palette.t}/${palette.n}`) {
    $('palette').dataset.key = `${palette.t}/${palette.n}`;
    $('palette').dataset.t = String(palette.t);
    $('palette').replaceChildren(
      ...palette.result.map(({ rgb, share }) => {
        const swatch = document.createElement('i');
        swatch.style.cssText = `background:rgb(${rgb.r} ${rgb.g} ${rgb.b});flex-grow:${Math.max(share, 0.004)}`;
        return swatch;
      })
    );
    $('timing').textContent =
      `The last palette arrived ${Math.round(palette.waited)} ms after you asked. The math took ${Math.round(palette.ms)} ms of that.`;
  }
  const notan = views.notan.value as
    | { t: number; n: number; result: ImageData }
    | undefined;
  if (notan && $('notan').dataset.key !== `${notan.t}/${notan.n}`) {
    $('notan').dataset.key = `${notan.t}/${notan.n}`;
    const canvas = $<HTMLCanvasElement>('notan');
    Object.assign(canvas, {
      width: notan.result.width,
      height: notan.result.height,
    });
    canvas.getContext('2d')!.putImageData(notan.result, 0, 0);
  }
  const made = (views.strip.value ?? views.strip.pieces) as Strip | undefined;
  if (made)
    $<HTMLCanvasElement>('strip')
      .getContext('2d')!
      .drawImage(made.canvas, 0, 0);
  const seat = (i: number) => {
    const job = running[i];
    return job ? `${job.study}${job.live ? '' : ' (stopping)'}` : 'free';
  };
  $('seats').textContent = Array.from({ length: SEATS }, (_, i) =>
    seat(i)
  ).join(', ');
  $('waiting').textContent = Object.entries(views)
    .map(([name, v]) => `${name} ${v.status}${v.old ? ', old one up' : ''}`)
    .join(' · ');
}
runner.subscribe(paint);

function open(src: string) {
  runner.close();
  target = null;
  $('strip').dataset.src = src;
  film.src = src;
  film.addEventListener(
    'loadeddata',
    () => {
      scrub.max = String(film.duration - 0.1); // the very end is not a frame you can seek to
      scrub.value = String(film.duration / 3);
      runner.ask('strip', { src: film.src });
      moved();
    },
    { once: true }
  );
}

scrub.oninput = moved;
colours.oninput = () => (
  ($('colours-n').textContent = colours.value),
  ask('palette')
);
levels.oninput = () => (
  ($('levels-n').textContent = levels.value),
  ask('notan')
);
dimmer.onchange = paint;
patience.oninput = () => (
  ($('patience-n').textContent = `${patience.value} ms`),
  paint()
);
dim.oninput = () => (($('dim-n').textContent = `${dim.value}%`), paint());
for (const page of ['colors', 'values'])
  $(`go-${page}`).onclick = () => runner.go(page);
for (const input of document.querySelectorAll<HTMLInputElement>(
  'input[name=leave]'
)) {
  input.onchange = () => runner.setLeave(input.value as 'pause' | 'carryOn');
}
$<HTMLInputElement>('file').onchange = (event) => {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (file) open(URL.createObjectURL(file));
};
Object.assign(window, {
  playground: {
    runner,
    mostWorkers: () => mostWorkers,
    workers: () => workers,
    seats: SEATS,
  },
});
film.addEventListener(
  'error',
  () =>
    ($('timing').textContent = 'No film here. Choose one of your own below.')
);
open('/film');
paint();
