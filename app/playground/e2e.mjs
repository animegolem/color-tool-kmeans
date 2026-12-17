// Drives the playground in real Chrome, as a person would, and as a restless one would.
// node app/playground/e2e.mjs --film path/to/film.mp4 [--seed 1] [--actions 300] [--shots dir]
// Chrome itself, not Playwright's Chromium, because that has no H.264.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(
  path.join(here, '..', '..', 'tauri-app', 'package.json')
);
const { chromium } = require('playwright');
const option = (name, fallback) =>
  process.argv.includes(name)
    ? process.argv[process.argv.indexOf(name) + 1]
    : fallback;
const port = 8751;
const shots = option('--shots', '');
let seed = Number(option('--seed', 1));
const rand = (n) => (
  (seed = (seed * 1103515245 + 12345) & 0x7fffffff),
  Math.floor((seed / 0x80000000) * n)
);
const pick = (xs) => xs[rand(xs.length)];

let bad = 0;
const check = (ok, what) => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok  ' : '  BAD '} ${what}`);
};

const server = spawn(
  process.execPath,
  [
    path.join(here, 'serve.mjs'),
    '--film',
    option('--film', ''),
    '--port',
    String(port),
  ],
  { stdio: ['ignore', 'pipe', 'inherit'] }
);
await new Promise((resolve) => server.stdout.once('data', resolve));
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1000, height: 1100 },
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://localhost:${port}/`);
  const status = (name) => page.locator(`#${name}`).getAttribute('data-status');
  const scrub = (t) =>
    page
      .locator('#scrub')
      .evaluate(
        (el, v) => ((el.value = v), el.dispatchEvent(new Event('input'))),
        t
      );
  const settled = async (name, ms = 30_000) =>
    page.waitForFunction(
      (n) =>
        ['ready', 'failed'].includes(document.getElementById(n).dataset.status),
      name,
      { timeout: ms }
    );
  const max = async () =>
    Number(await page.locator('#scrub').getAttribute('max'));
  await settled('palette');
  const end = await max();

  const set = (id, v) =>
    page
      .locator(id)
      .evaluate(
        (el, to) => ((el.value = to), el.dispatchEvent(new Event('input'))),
        v
      );
  for (const k of [16, 82]) {
    await set('#colours', k);
    await page.waitForFunction(
      () => document.getElementById('palette').dataset.status === 'ready'
    );
    const { samples } = await page.evaluate(() => ({
      samples: globalThis.playground.runner.view('palette').value.samples,
    }));
    console.log(
      `Scrubbing with ${k} colours over ${samples} pixels, strip ${await status('strip')}`
    );
    const waits = [];
    const maths = [];
    for (let round = 0; round < 12; round += 1) {
      const from = rand(end - 12);
      for (let i = 0; i < 25; i += 1) {
        await scrub(from + i * 0.4);
        await page.waitForTimeout(16);
      }
      // The page's own clock, from the last move to the palette for that moment arriving. A clock started here would
      // miss the time it takes this script to reach the page.
      await page.waitForFunction(
        () => {
          const box = document.getElementById('palette');
          return (
            box.dataset.status === 'ready' &&
            Number(box.dataset.t) ===
              Number(document.getElementById('scrub').value)
          );
        },
        null,
        { timeout: 20_000 }
      );
      const [wait, math] = await page.evaluate(() => {
        const { waited, ms } =
          globalThis.playground.runner.view('palette').value;
        return [waited, ms];
      });
      maths.push(math);
      waits.push(wait);
    }
    waits.sort((a, b) => a - b);
    console.log(
      `        waits after each scrub, in ms: ${waits.map((w) => Math.round(w)).join(' ')}`
    );
    check(
      waits.at(-1) <= 500,
      `the palette catches up within half a second of stopping: slowest ${Math.round(waits.at(-1))} ms, middle ${Math.round(waits[6])} ms`
    );
    maths.sort((a, b) => a - b);
    console.log(
      `        of which the math, in its worker: ${maths.map((w) => Math.round(w)).join(' ')}`
    );
  }
  const most = () => page.evaluate(() => globalThis.playground.mostWorkers());
  check(
    (await most()) <= 2,
    `never more than 2 workers: most at once was ${await most()}`
  );

  console.log('Is it the right palette?');
  const colour = await page.evaluate(() => {
    const video = document.getElementById('film');
    const pad = Object.assign(document.createElement('canvas'), {
      width: 320,
      height: 134,
    }).getContext('2d');
    pad.drawImage(video, 0, 0, 320, 134);
    const px = pad.getImageData(0, 0, 320, 134).data;
    const frame = [0, 0, 0];
    for (let i = 0; i < px.length; i += 1)
      if (i % 4 < 3) frame[i % 4] += px[i] / (px.length / 4);
    const swatches = globalThis.playground.runner.view('palette').value.result;
    const palette = ['r', 'g', 'b'].map((c) =>
      swatches.reduce((sum, s) => sum + s.rgb[c] * s.share, 0)
    );
    return { frame: frame.map(Math.round), palette: palette.map(Math.round) };
  });
  check(
    colour.frame.every((c, i) => Math.abs(c - colour.palette[i]) <= 4),
    `its average colour is the picture's: ${colour.palette} and ${colour.frame}`
  );
  await page.waitForTimeout(300); // let the fade end
  if (shots) await page.screenshot({ path: path.join(shots, 'colors.png') });

  console.log('The film strip, for someone who has never opened this film');
  // A new context has an empty memory, so the strip is really made.
  const visitor = await browser.newContext({
    viewport: { width: 1000, height: 1100 },
  });
  const fresh = await visitor.newPage();
  fresh.on('pageerror', (e) => errors.push(String(e)));
  const strip = () =>
    fresh.evaluate(() => {
      const { status, pieces, value } =
        globalThis.playground.runner.view('strip');
      return { status, done: (value ?? pieces)?.done ?? 0 };
    });
  const reach = (n) =>
    fresh.waitForFunction(
      (least) => {
        const { pieces, value } = globalThis.playground.runner.view('strip');
        return ((value ?? pieces)?.done ?? 0) >= least;
      },
      n,
      { timeout: 60_000, polling: 'raf' }
    );
  /** The strip as drawn: how many of its 160 columns have a picture, and a fingerprint of the pixels. */
  const picture = () =>
    fresh.evaluate(() => {
      const canvas = document.getElementById('strip');
      const { data } = canvas
        .getContext('2d')
        .getImageData(0, 0, canvas.width, canvas.height);
      let filled = 0;
      let print = 0;
      for (let x = 0; x < 160; x += 1)
        filled += data[(36 * canvas.width + x * 8 + 4) * 4 + 3] > 0 ? 1 : 0;
      for (const byte of data) print = (Math.imul(print, 31) + byte) | 0;
      return { filled, print };
    });
  const opened = Date.now();
  await fresh.goto(`http://localhost:${port}/`);
  if (option('--fill', ''))
    await fresh.selectOption('#fill', option('--fill', ''));
  // Golem: "some odd movement like it's loading in frames and splitting over and over". A part once drawn must stay.
  const columns = () =>
    fresh.evaluate(() => {
      const canvas = document.getElementById('strip');
      const { data } = canvas
        .getContext('2d')
        .getImageData(0, 0, canvas.width, canvas.height);
      return Array.from({ length: 160 }, (_, x) => {
        let print = 0;
        let empty = true;
        for (let y = 0; y < canvas.height; y += 6) {
          const at = (y * canvas.width + x * 8 + 3) * 4;
          empty &&=
            data[at] === 0xe2 && data[at + 1] === 0xdd && data[at + 2] === 0xd0; // the strip's empty shade
          for (let k = 0; k < 4; k += 1)
            print = (Math.imul(print, 31) + data[at + k]) | 0;
        }
        return { print, empty };
      });
    });
  await reach(20);
  const first = await columns();
  await reach(60);
  const later = await columns();
  const drawn = first.filter((c) => !c.empty).length;
  const moved = first.filter(
    (c, x) => !c.empty && c.print !== later[x].print
  ).length;
  check(
    (drawn > 0 || option('--fill', '') === 'whenDone') && moved === 0,
    `nothing drawn moves while the rest comes in: ${moved} of ${drawn} drawn columns changed`
  );
  await fresh.click('#go-values');
  const left = await strip();
  await fresh.waitForTimeout(700);
  const still = await strip();
  check(
    still.status === 'paused' && still.done === left.done && left.done < 160,
    `it stands still while you are away, at ${left.done} of 160`
  );
  await fresh.click('#go-colors');
  const back = await strip();
  check(
    back.done >= left.done,
    `and carries on from ${back.done}, not from the start`
  );

  await reach(80);
  await fresh.waitForTimeout(0);
  await fresh.reload();
  await reach(1);
  const half = await strip();
  check(
    half.done >= 40,
    `refreshed part-way, it picks up at ${half.done} of 160`
  );
  await reach(160);
  await fresh.waitForFunction(
    () => document.getElementById('strip').dataset.status === 'ready'
  );
  const whole = await picture();
  await fresh.waitForTimeout(500); // it is put away just after it is shown
  const again = Date.now();
  await fresh.reload();
  await reach(160);
  const ms = Date.now() - again;
  const same = await picture();
  check(
    same.print === whole.print && same.filled === 160,
    `refreshed when finished, the same strip is back ${ms} ms after the refresh`
  );
  await visitor.close();

  console.log('Failing');
  await page.selectOption('#trouble', 'once');
  await scrub(20);
  await page.waitForFunction(
    () => document.getElementById('trouble').value === 'never'
  );
  await settled('palette');
  check((await status('palette')) === 'ready', 'one failure mends itself');
  await page.selectOption('#trouble', 'always');
  await scrub(30);
  await settled('palette');
  const note = await page.locator('#palette-note').textContent();
  check(
    (await status('palette')) === 'failed' && /Retry/.test(note),
    `two failures say so: "${note}"`
  );
  if (shots) await page.screenshot({ path: path.join(shots, 'failed.png') });
  await page.selectOption('#trouble', 'never');
  await page.click('#palette-note button');
  await settled('palette');
  check((await status('palette')) === 'ready', 'and Retry mends it');

  const actions = Number(option('--actions', 300));
  console.log(
    `A restless user: ${actions} random things, seed ${option('--seed', 1)}`
  );
  const restless = {
    scrub: () => scrub(rand(end)),
    drag: async () => {
      const from = rand(end - 5);
      for (let i = 0; i < 8; i += 1) await scrub(from + i * 0.3);
    },
    colours: () =>
      page
        .locator('#colours')
        .evaluate(
          (el, v) => ((el.value = v), el.dispatchEvent(new Event('input'))),
          4 + rand(78)
        ),
    page: () => page.click(pick(['#go-colors', '#go-values'])),
    leave: () =>
      page
        .locator(`input[name=leave][value=${pick(['pause', 'carryOn'])}]`)
        .check(),
    trouble: () =>
      page.selectOption('#trouble', pick(['never', 'never', 'once', 'always'])),
    slow: () => page.selectOption('#slow', pick(['0', '0', '600'])),
    wait: () => page.waitForTimeout(rand(250)),
  };
  for (let i = 0; i < actions; i += 1)
    await restless[pick(Object.keys(restless))]();
  await page.selectOption('#trouble', 'never');
  await page.selectOption('#slow', '0');
  for (const [where, names] of [
    ['values', ['notan']],
    ['colors', ['palette', 'strip']],
  ]) {
    await page.click(`#go-${where}`);
    for (const name of names) {
      await settled(name, 60_000);
      if ((await status(name)) === 'failed')
        await page
          .click(`#${name}-note button`)
          .then(() => settled(name, 60_000));
      check((await status(name)) === 'ready', `${name} is ready once you stop`);
    }
  }
  const now = await page.evaluate(() => [
    document.getElementById('scrub').value,
    document.getElementById('palette').dataset.t,
    globalThis.playground.workers(),
  ]);
  check(
    Number(now[0]) === Number(now[1]),
    `the palette is for the moment on screen: ${now[0]} and ${now[1]}`
  );
  check(
    (await most()) <= 2 && now[2] === 0,
    `still never more than 2 workers (most ${await most()}), and none left running (${now[2]})`
  );
  check(
    errors.length === 0,
    `no errors in the page ${errors.slice(0, 3).join('; ')}`
  );
} finally {
  await browser.close();
  server.kill();
}
console.log(bad ? `\nFAIL (${bad})` : '\nPASS');
process.exit(bad ? 1 : 0);
