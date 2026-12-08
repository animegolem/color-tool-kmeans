import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { fuzz, shrink } from './fuzz.ts';
import { createRunner, type Work } from './runner.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const RUNS = Number(process.env.FUZZ_RUNS ?? 1500);
const SEED = Number(process.env.FUZZ_SEED ?? 1);
const studies = [
  { name: 'palette', page: 'colors', rank: 1 },
  { name: 'notan', page: 'values', rank: 2 },
];
const turns = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((r) => setImmediate(r));
};
const make = (palette: Work) =>
  createRunner({
    studies,
    seats: 1,
    leave: 'pause',
    page: 'colors',
    limitMs: 60_000,
    stopMs: 1000,
    work: { palette, notan: async () => 'notan' },
  });

test('a failure is tried once more by itself, then says so and waits for Retry', async () => {
  let goes = 0;
  const runner = make(async () => {
    goes += 1;
    if (goes <= 2) throw new Error(`go ${goes}`);
    return 'fine';
  });
  runner.ask('palette', 'a');
  await turns();
  assert.equal(goes, 2);
  assert.equal(runner.view('palette').status, 'failed');
  assert.equal((runner.view('palette').error as Error).message, 'go 2');
  runner.retry('palette');
  await turns();
  assert.deepEqual(runner.view('palette'), {
    value: 'fine',
    pieces: undefined,
    old: false,
    status: 'ready',
    error: undefined,
  });
});

test('leaving a page pauses its work, and coming back carries on from the pieces it kept', async () => {
  const started: number[] = [];
  let gate = () => {};
  const runner = make(({ signal, saved, save }) => {
    const from = (saved as number | undefined) ?? 0;
    started.push(from);
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('stopped')));
      save(from + 5);
      gate = () => resolve(from + 5);
    });
  });
  runner.ask('palette', 'a');
  await turns();
  runner.go('values');
  await turns();
  assert.equal(runner.view('palette').status, 'paused');
  runner.go('colors');
  await turns();
  assert.deepEqual(started, [0, 5]);
  gate();
  await turns();
  assert.equal(runner.view('palette').value, 10);
});

test('the old result stays up, marked old, until the new one arrives', async () => {
  let gate = () => {};
  const runner = make(
    ({ input }) => new Promise((resolve) => (gate = () => resolve(input)))
  );
  runner.ask('palette', 'first');
  await turns();
  gate();
  await turns();
  runner.ask('palette', 'second');
  await turns();
  assert.deepEqual(runner.view('palette'), {
    value: 'first',
    pieces: undefined,
    old: true,
    status: 'working',
    error: undefined,
  });
  gate();
  await turns();
  assert.deepEqual(runner.view('palette'), {
    value: 'second',
    pieces: undefined,
    old: false,
    status: 'ready',
    error: undefined,
  });
});

test(`${RUNS} random users with badly behaved jobs, from seed ${SEED}`, async () => {
  const bad = await fuzz(createRunner, SEED, RUNS);
  if (bad === null) return;
  const shortest = await shrink(createRunner, bad.ops, bad.seats);
  assert.fail(
    `seed ${bad.seed}, ${bad.seats} at once: ${bad.problem}\nshortest script:\n${shortest.map((o) => JSON.stringify(o)).join('\n')}`
  );
});

// Can the fuzzer see a bug? Each of these is one plausible mistake, made in a copy of the real code.
const MISTAKES: [string, 'plan.ts' | 'runner.ts', string, string][] = [
  [
    'never stops superseded work',
    'plan.ts',
    'return job.live && !still ?',
    'return false && !still ?',
  ],
  ['retries forever', 'plan.ts', 'f.fails[job.study] + 1 }', '0 }'],
  [
    'gives up after one failure',
    'plan.ts',
    'f.fails[job.study] + 1 }',
    'TRIES }',
  ],
  [
    'does not pause when you leave',
    'plan.ts',
    "policy.leave === 'carryOn' || here(s)",
    'true',
  ],
  [
    'frees a seat before the job has stopped',
    'runner.ts',
    'clock.after(stopMs, () => lose(undefined))',
    'clock.after(0, () => lose(undefined))',
  ],
  [
    'has no time limit',
    'runner.ts',
    'clock.after(limitMs, timeUp)',
    '() => {}',
  ],
  [
    'waits forever for a job that will not stop',
    'runner.ts',
    'clock.after(stopMs, () => lose(undefined))',
    '() => {}',
  ],
  [
    'counts a stopped job as failed',
    'runner.ts',
    "if (halted) end('stopped');",
    "if (false) end('stopped');",
  ],
  [
    'keeps a result nobody wants',
    'runner.ts',
    'if (wanted()) keep();',
    'keep();',
  ],
  [
    'hands old pieces to new work',
    'runner.ts',
    'input,\n        error: undefined,\n        saved: undefined,',
    'input,\n        error: undefined,',
  ],
  [
    'marks nothing as old',
    'runner.ts',
    'old: value !== undefined && !ready',
    'old: false',
  ],
];
test('the fuzzer catches planted mistakes', async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'job-runner-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  for (const [i, [what, file, find, replace]] of MISTAKES.entries()) {
    await t.test(what, async () => {
      const dir = path.join(tmp, String(i));
      fs.mkdirSync(dir);
      for (const f of ['plan.ts', 'runner.ts']) {
        const text = fs.readFileSync(path.join(here, f), 'utf8');
        if (f === file)
          assert.equal(
            text.split(find).length,
            2,
            `the mistake no longer fits ${file}: ${find}`
          );
        fs.writeFileSync(
          path.join(dir, f),
          f === file ? text.replace(find, () => replace) : text
        );
      }
      // In its own process, because some mistakes end in a crash with nobody to catch it.
      const run = [
        `import { createRunner } from ${JSON.stringify(pathToFileURL(path.join(dir, 'runner.ts')).href)};`,
        `import { fuzz } from ${JSON.stringify(pathToFileURL(path.join(here, 'fuzz.ts')).href)};`,
        'const bad = await fuzz(createRunner, 1, 400);',
        'console.log(JSON.stringify(bad && { seed: bad.seed, problem: bad.problem }));',
      ].join('\n');
      const { stdout } = spawnSync(
        process.execPath,
        ['--input-type=module', '-e', run],
        { encoding: 'utf8', timeout: 120_000 }
      );
      const bad = JSON.parse(stdout) as {
        seed: number;
        problem: string;
      } | null;
      assert.ok(bad !== null, 'the fuzzer did not notice');
      t.diagnostic(`${what}: seed ${bad.seed}: ${bad.problem}`);
    });
  }
});

// The shell checks again whether a result is wanted, so breaking that rule in plan.ts alone shows nothing on screen.
// The every-state test is what must notice it.
test('the every-state test catches a planner that accepts any result', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-plan-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const right = 'const wanted = f.want[job.study] === job.ver;';
  const plan = fs.readFileSync(path.join(here, 'plan.ts'), 'utf8');
  assert.equal(plan.split(right).length, 2);
  fs.writeFileSync(
    path.join(dir, 'plan.ts'),
    plan.replace(right, 'const wanted = true;')
  );
  fs.copyFileSync(
    path.join(here, 'plan.test.ts'),
    path.join(dir, 'plan.test.ts')
  );
  const env = { ...process.env, NODE_TEST_CONTEXT: undefined };
  const { status, stdout } = spawnSync(
    process.execPath,
    ['--test', path.join(dir, 'plan.test.ts')],
    { encoding: 'utf8', env }
  );
  assert.notEqual(status, 0);
  assert.match(stdout, /states than the model|!==/);
});
