// Slice 2 in real Chrome, against the built site (npm run build first): moving colour on the Grade page.
// The pictures are flat blocks of known colours, so where a dragged colour must land is known exactly: the same sum
// the GPU does (regradeRef), run here. node e2e/grade.mjs [--shots dir]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { oklabToRgb, rgbToOklab } from '../src/grade/oklab.ts';
import { regradeRef } from '../src/grade/regrade.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(here, '..');
const require = createRequire(path.join(app, 'package.json'));
const { chromium } = require('playwright-core'); // drives the Chrome installed on this machine
const option = (name, fallback) =>
  process.argv.includes(name)
    ? process.argv[process.argv.indexOf(name) + 1]
    : fallback;
const shots = option('--shots', '');
const PORT = 8764;
const S = (160 - 14) / 0.32; // the wheel's pixels per unit of a and b (GradeWheel.svelte)

let bad = 0;
/** Measured against a goal; reported, not counted as a failure. */
const measure = (ok, what) =>
  console.log(`${ok ? '  ok  ' : '  MISS'} ${what}`);
const check = (ok, what) => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok  ' : '  BAD '} ${what}`);
};
const A = [
  ['#C8372D', 0.4],
  ['#2D5AC8', 0.3],
  ['#3C9646', 0.2],
  ['#EBE1C8', 0.1],
];
const B = [
  ['#7A3C8C', 0.5],
  ['#F0A028', 0.5],
];
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
/** The first three channels (red, green, blue) match within d levels. */
const within = (a, b, d = 2) =>
  [0, 1, 2].every((i) => Math.abs(a[i] - b[i]) <= d);
/** The middle of each band, as a fraction of the width. */
const middles = (bands) => {
  let x = 0;
  return bands.map(([, share]) => ((x += share), x - share / 2));
};

const server = spawn(
  path.join(app, 'node_modules', '.bin', 'vite'),
  ['preview', '--port', String(PORT)],
  {
    cwd: app,
    stdio: ['ignore', 'pipe', 'inherit'],
  }
);
await new Promise((resolve) =>
  server.stdout.on('data', (d) => /Local/.test(String(d)) && resolve())
);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on(
    'response',
    (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`)
  );
  page.setDefaultTimeout(30_000); // no wait in this test may be endless
  await page.goto(`http://localhost:${PORT}/#/colors`);

  const make = (bands, w, h, clear = false) =>
    page.evaluate(
      async ({ bands, w, h, clear }) => {
        const canvas = new OffscreenCanvas(w, h);
        const g = canvas.getContext('2d');
        let x = 0;
        for (const [colour, share] of bands) {
          g.fillStyle = colour;
          if (!clear) g.fillRect(Math.round(x), 0, Math.ceil(share * w), h);
          x += share * w;
        }
        if (clear) {
          g.fillStyle = bands[0][0];
          g.fillRect(w / 4, h / 4, w / 2, h / 2);
        }
        const blob = await canvas.convertToBlob({ type: 'image/png' });
        return [...new Uint8Array(await blob.arrayBuffer())];
      },
      { bands, w, h, clear }
    );
  const open = async (name, bytes) =>
    page.locator('input[type=file]').setInputFiles({
      name,
      mimeType: 'image/png',
      buffer: Buffer.from(bytes),
    });
  const go = (where) => page.evaluate((w) => (location.hash = `#/${w}`), where);
  const slider = (label, value) =>
    page
      .locator('label', { hasText: label })
      .locator('input')
      .evaluate((el, v) => {
        el.value = String(v);
        el.dispatchEvent(new Event('input', { bubbles: true }));
      }, value);
  /** RGBA of the before or after picture at fractions of its width and height. */
  const at = (which, fx, fy = 0.5) =>
    page.evaluate(
      ([w, fx, fy]) => {
        const c = document.querySelector(`canvas[aria-label=${w}]`);
        const t = new OffscreenCanvas(c.width, c.height).getContext('2d');
        t.drawImage(c, 0, 0);
        return [
          ...t.getImageData(
            Math.floor(fx * c.width),
            Math.floor(fy * c.height),
            1,
            1
          ).data,
        ];
      },
      [which, fx, fy]
    );
  const bandsAfter = (bands) =>
    Promise.all(middles(bands).map((fx) => at('After', fx)));
  const same = async (bands) => {
    const before = await Promise.all(
      middles(bands).map((fx) => at('Before', fx))
    );
    const after = await bandsAfter(bands);
    return before.every((b, i) => within(b, after[i], 1));
  };
  const dots = (n) =>
    page.waitForFunction(
      (k) => document.querySelectorAll('.dot').length === k,
      n,
      { timeout: 30_000 }
    );
  const settle = () => page.waitForTimeout(150);
  /** Drag a colour's dot on the wheel by dx, dy screen pixels. Returns the move in OKLab. */
  const drag = async (n, dx, dy) => {
    const box = await page
      .getByRole('slider', { name: `colour ${n}`, exact: true })
      .boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
    await settle();
    return [0, dx / S, -dy / S];
  };

  console.log('A picture with known colours, on Grade');
  await open('blocks.png', await make(A, 800, 600));
  await page.waitForSelector('li');
  await slider('Colours', 4);
  await page.waitForFunction(
    () =>
      document.querySelectorAll('li').length === 4 &&
      !document.querySelector('section.old')
  );
  await go('grade');
  await dots(4);
  await settle();
  check(
    await same(A),
    'with no moves, the after picture is the before picture, within a level'
  );

  console.log('A click is not a move');
  const box0 = await page
    .getByRole('slider', { name: 'colour 2', exact: true })
    .boundingBox();
  await page.mouse.click(box0.x + box0.width / 2, box0.y + box0.height / 2);
  await settle();
  check(
    !(await page.getByRole('button', { name: /Reset/ }).isVisible()) &&
      (await page.getByRole('button', { name: '+ Save' }).isDisabled()),
    'clicking a dot without dragging leaves nothing to reset or save'
  );

  console.log('Moving one colour');
  await page.getByRole('button', { name: 'one colour' }).click();
  const C = new Float32Array(A.flatMap(([c]) => rgbToOklab(...rgb(c))));
  const delta = await drag(1, -48, 20);
  const OFF = new Float32Array(C.length);
  OFF.set(delta, 0);
  const want = A.map(([c]) =>
    oklabToRgb(regradeRef(rgbToOklab(...rgb(c)), C, OFF))
  );
  const got = await bandsAfter(A);
  check(
    within(got[0], want[0]),
    `the red lands where the sum says: ${got[0].slice(0, 3)} against ${want[0]}`
  );
  check(
    got.slice(1).every((g, i) => within(g, rgb(A[i + 1][0]))),
    `and the other three stay: ${got
      .slice(1)
      .map((g) => g.slice(0, 3).join(','))
      .join(' ')}`
  );
  check(
    await page.getByRole('button', { name: '1 moved · Reset' }).isVisible(),
    'it says 1 moved, with Reset'
  );
  check(
    (await page.locator('.modified li').count()) === 1,
    'and lists the one modified colour'
  );
  if (shots)
    await page.screenshot({ path: path.join(shots, 'slice2-moved.png') });

  console.log('Saving, and choosing between versions');
  await page.getByRole('button', { name: '+ Save' }).click();
  check(
    await page.locator('.version.here', { hasText: '1' }).isVisible(),
    'Save makes version 1, and it is the one shown'
  );
  await drag(2, 30, -30);
  check(
    (await page.locator('.version.here').count()) === 0,
    'a new move is unsaved: no version is marked'
  );
  await page.locator('.version', { hasText: 'Original' }).click();
  await settle();
  check(
    (await page.locator('.version', { hasText: /^\s*2\s*$/ }).count()) === 1,
    'choosing the original saved the unsaved move first, as version 2'
  );
  check(await same(A), 'and the original is the before picture');
  await page.locator('.version', { hasText: /^\s*1\s*$/ }).click();
  await settle();
  const one = await bandsAfter(A);
  check(
    within(one[0], want[0]) && within(one[1], rgb(A[1][0])),
    'version 1 is the red move alone, as saved'
  );

  console.log('Reset');
  await page.getByRole('button', { name: /moved · Reset/ }).click();
  await settle();
  check(await same(A), 'Reset puts the picture back');
  check(
    (await page.locator('.version').count()) === 4,
    'and keeps the saved versions (Original, 1, 2, Save)'
  );

  console.log('New settings on Colors do not move a grade that has moves');
  await page.locator('.version', { hasText: /^\s*1\s*$/ }).click();
  await go('colors');
  await slider('Colours', 3);
  await page.waitForFunction(
    () =>
      document.querySelectorAll('li').length === 3 &&
      !document.querySelector('section.old')
  );
  await go('grade');
  await settle();
  const kept = await bandsAfter(A);
  check(
    within(kept[0], want[0]) && within(kept[1], rgb(A[1][0])),
    'version 1 still moves the red, on its own four colours'
  );
  await slider('Colours', 4).catch(() => {});

  console.log('A new picture, opened on Grade');
  await open('second.png', await make(B, 600, 400));
  await dots(2).catch(() => {});
  check(
    (await page.locator('.dot').count()) >= 2,
    'its palette arrives while on Grade, though it is made for Colors'
  );
  await settle();
  check(await same(B), 'and it starts with no moves');
  check(
    (await page.locator('.version').count()) === 2,
    'and no saved versions from the last picture (Original, Save)'
  );

  console.log('A cut-out stays see-through');
  await open('cutout.png', await make([['#C8372D', 1]], 400, 300, true));
  await page.waitForFunction(
    () => document.querySelectorAll('.dot').length >= 1
  );
  await settle();
  await drag(1, -40, 0);
  const clear = await at('After', 0.05, 0.05);
  const shape = await at('After', 0.5, 0.5);
  check(
    clear[3] === 0 && shape[3] === 255,
    `the clear part stays clear (alpha ${clear[3]}), the shape stays solid (${shape[3]})`
  );

  const actions = Number(option('--actions', 80));
  let seed = Number(option('--seed', 1));
  const rand = (n) => (
    (seed = (seed * 1103515245 + 12345) & 0x7fffffff),
    Math.floor((seed / 0x80000000) * n)
  );
  console.log(
    `A restless user on Grade: ${actions} random things, seed ${option('--seed', 1)}`
  );
  const pictures = { A: await make(A, 640, 480), B: await make(B, 480, 360) };
  let last = 'B';
  for (let i = 0; i < actions; i += 1) {
    const what = rand(12);
    const count = await page.locator('.dot').count();
    if (what < 4 && count) {
      const b = await page
        .locator('.dot')
        .nth(rand(count))
        .boundingBox()
        .catch(() => null);
      if (b) {
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
        await page.mouse.down();
        await page.mouse.move(
          b.x + b.width / 2 + rand(60) - 30,
          b.y + b.height / 2 + rand(60) - 30,
          { steps: 3 }
        );
        if (rand(4) === 0)
          await open(`${(last = rand(2) ? 'A' : 'B')}.png`, pictures[last]); // a new picture mid-drag
        await page.mouse.up();
      }
    } else if (what < 5) {
      const save = page.getByRole('button', { name: '+ Save' });
      await save.click({ force: true }); // as a hand would: it may just have been disabled
    } else if (what < 7) {
      const versions = await page.locator('.version').count();
      if (versions > 1)
        await page
          .locator('.version')
          .nth(rand(versions - 1))
          .click({ force: true, timeout: 2000 })
          .catch(() => {});
    } else if (what < 8) {
      const reset = page.getByRole('button', { name: /Reset/ });
      if (await reset.isVisible())
        await reset.click({ force: true, timeout: 2000 }).catch(() => {}); // it may just have gone
    } else if (what < 9)
      await page
        .getByRole('button', { name: rand(2) ? 'one colour' : 'as a net' })
        .click({ force: true, timeout: 2000 })
        .catch(() => {});
    else if (what < 10)
      await open(`${(last = rand(2) ? 'A' : 'B')}.png`, pictures[last]);
    else await page.waitForTimeout(rand(120));
  }
  await page.locator('.version', { hasText: 'Original' }).click();
  await settle();
  const bands = last === 'A' ? A : B;
  // Its palette has arrived: Colours is still 3 here, so the dots need not match the bands.
  await page.waitForFunction(
    () => document.querySelectorAll('.dot').length >= 1,
    null,
    { timeout: 30_000 }
  );
  await settle();
  check(
    await same(bands),
    'once still, choosing Original shows the last picture unchanged'
  );

  const painting = option(
    '--painting',
    path.join(
      app,
      '..',
      '..',
      'regrade-spike',
      'spike',
      'regrade',
      'media',
      'vangogh.jpg'
    )
  );
  const fs = await import('node:fs');
  if (fs.existsSync(painting)) {
    console.log('Dragging on a real painting with 100 colours, the most');
    await go('colors');
    await page.locator('input[type=file]').setInputFiles(painting);
    await page.waitForFunction(
      () =>
        document.querySelector('canvas') &&
        document.querySelectorAll('li').length > 0
    );
    await slider('Colours', 100);
    await page.waitForFunction(
      () =>
        !document.querySelector('section.old') &&
        /94 more/.test(document.body.textContent)
    );
    await go('grade');
    await dots(100);
    await page.getByRole('button', { name: 'as a net' }).click();
    await page.evaluate(() => {
      globalThis.__frames = [];
      const tick = (t) => (
        globalThis.__frames.push(t),
        globalThis.__frames.length < 2000 && requestAnimationFrame(tick)
      );
      requestAnimationFrame(tick);
    });
    const box = await page
      .getByRole('slider', { name: 'colour 1', exact: true })
      .boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 40; i += 1)
      await page.mouse.move(
        box.x + box.width / 2 - i * 2,
        box.y + box.height / 2 + i
      );
    await page.mouse.up();
    const gaps = await page.evaluate(() => {
      const f = globalThis.__frames;
      return f
        .slice(1)
        .map((t, i) => t - f[i])
        .sort((a, b) => a - b);
    });
    const median = gaps[Math.floor(gaps.length / 2)];
    const worst = gaps.at(-1);
    measure(
      median <= 34,
      `while dragging, frames came every ${median.toFixed(0)} ms in the middle, ${worst.toFixed(0)} ms at worst (goal: 33 or better)`
    );
  }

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
