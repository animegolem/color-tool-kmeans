// Drives the real runner with random users and badly behaved jobs, on a pretend clock, and checks it from the outside:
// what the jobs saw and what the screen showed, not what plan.ts believes. A failing run is cut down to the
// shortest script that still fails.
import type { createRunner as CreateRunner, Runner } from './runner.ts';

type How = 'ok' | 'fail' | 'hang' | 'late' | 'deaf' | 'stone' | 'dieOnStop';
export type Op =
  | { op: 'ask'; study: string; jobs: { ms: number; how: How }[] }
  | { op: 'retry'; study: string }
  | { op: 'go'; page: string }
  | { op: 'close' }
  | { op: 'wait'; ms: number }
  | { op: 'leave'; leave: 'pause' | 'carryOn' };

const STUDIES = [
  { name: 'palette', page: 'colors', rank: 1 },
  { name: 'notan', page: 'values', rank: 2 },
  { name: 'strip', page: 'colors', rank: 3 },
];
const PAGES = ['colors', 'values'];
const LIMIT = 1000;
const STOP = 50;

export function random(seed: number) {
  let a = seed >>> 0;
  const unit = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    int: (n: number) => Math.floor(unit() * n),
    pick: <T>(xs: readonly T[]) => xs[Math.floor(unit() * xs.length)],
  };
}

export function script(seed: number): Op[] {
  const r = random(seed);
  const hows: How[] = [
    'ok',
    'ok',
    'ok',
    'ok',
    'fail',
    'fail',
    'hang',
    'late',
    'deaf',
    'stone',
    'dieOnStop',
  ];
  const ops: Op[] = [];
  for (let i = 3 + r.int(28); i > 0; i -= 1) {
    const kind = r.int(20);
    if (kind < 9) {
      const jobs = Array.from({ length: 4 }, () => ({
        ms: 1 + r.int(r.pick([5, 60, 400])),
        how: r.pick(hows),
      }));
      ops.push({ op: 'ask', study: r.pick(STUDIES).name, jobs });
    } else if (kind < 14)
      ops.push({ op: 'wait', ms: r.int(r.pick([3, 40, 600])) });
    else if (kind < 17) ops.push({ op: 'go', page: r.pick(PAGES) });
    else if (kind < 18) ops.push({ op: 'retry', study: r.pick(STUDIES).name });
    else if (kind < 19) ops.push({ op: 'close' });
    else
      ops.push({ op: 'leave', leave: r.pick(['pause', 'carryOn'] as const) });
  }
  return ops;
}

/** Runs one script. Returns the first broken promise in words, or null. */
export async function play(
  createRunner: typeof CreateRunner,
  ops: Op[],
  seats: number
): Promise<string | null> {
  // A broken assert inside a promise has no caller to throw to, so listen for it.
  let thrown: unknown = null;
  const hear = (error: unknown) => void (thrown ??= error);
  process.on('unhandledRejection', hear);
  try {
    const problem = await playOnce(createRunner, ops, seats);
    return thrown === null ? problem : `threw: ${String(thrown)}`;
  } catch (error) {
    return `threw: ${String(error)}`;
  } finally {
    process.off('unhandledRejection', hear);
  }
}

async function playOnce(
  createRunner: typeof CreateRunner,
  ops: Op[],
  seats: number
): Promise<string | null> {
  let now = 0;
  let order = 0;
  type Timer = { at: number; order: number; run: () => void };
  const timers = new Set<Timer>();
  const after = (ms: number, run: () => void) => {
    const timer = { at: now + ms, order: (order += 1), run };
    timers.add(timer);
    return () => void timers.delete(timer);
  };
  const turn = () => new Promise<void>((resolve) => setImmediate(resolve));
  let problem: string | null = null;
  const demand = (ok: boolean, what: string) => {
    if (!ok && problem === null) problem = `${what} (at ${now} ms)`;
  };

  type Input = { n: number; study: string; jobs: { ms: number; how: How }[] };
  type Go = {
    input: Input;
    signal: AbortSignal;
    told: number | null;
    over: boolean;
    failed: boolean;
  };
  const goes: Go[] = [];
  const wanted = new Map<string, Input>();
  let leave: 'pause' | 'carryOn' = 'pause';
  let page = 'colors';
  let asked = 0;
  let freshTries = new Map<Input, number>();

  const work = Object.fromEntries(
    STUDIES.map((s) => [
      s.name,
      ({
        input,
        signal,
        saved,
        save,
      }: {
        input: unknown;
        signal: AbortSignal;
        saved: unknown;
        save: (x: unknown) => void;
      }) =>
        new Promise<unknown>((resolve, reject) => {
          const mine = input as Input;
          const go: Go = {
            input: mine,
            signal,
            told: null,
            over: false,
            failed: false,
          };
          const turnNo = goes.filter((g) => g.input === mine).length;
          const { ms, how } = mine.jobs[turnNo % mine.jobs.length];
          goes.push(go);
          demand(
            mine.study === s.name,
            `${s.name} was given ${mine.study}'s input`
          );
          demand(
            saved === undefined || (saved as Input) === mine,
            `${s.name} was given pieces saved for something else`
          );
          const busy = goes.filter(
            (g) => !g.over && !(g.told !== null && now - g.told >= STOP)
          ).length;
          demand(
            busy <= seats,
            `${busy} jobs at once, and only ${seats} allowed`
          );
          const settle = (finish: () => void) => {
            if (go.over) return;
            go.over = true;
            finish();
          };
          const cancel =
            how === 'hang' || how === 'stone'
              ? () => {}
              : after(ms, () =>
                  settle(() =>
                    how === 'fail'
                      ? ((go.failed = !signal.aborted),
                        reject(new Error('boom')))
                      : resolve(mine)
                  )
                );
          if (how !== 'hang' && how !== 'stone')
            after(Math.floor(ms / 2), () => save(mine));
          signal.addEventListener('abort', () => {
            go.told = now;
            if (how === 'deaf' || how === 'stone') return; // never listens. A stone never finishes either
            if (how === 'late')
              return void (cancel(),
              after(3, () => settle(() => resolve(mine)))); // was done already
            cancel();
            after(how === 'dieOnStop' ? 7 : 0, () =>
              settle(() => reject(new Error('stopped')))
            );
          });
        }),
    ])
  );
  const runner: Runner = createRunner({
    studies: STUDIES,
    seats,
    leave,
    page,
    work,
    limitMs: LIMIT,
    stopMs: STOP,
    clock: { after },
  });

  const look = () => {
    for (const s of STUDIES) {
      const view = runner.view(s.name);
      const want = wanted.get(s.name);
      const value = view.value as Input | undefined;
      demand(
        value === undefined || value.study === s.name,
        `${s.name} shows another study's result`
      );
      demand(
        (view.status === 'empty') === (want === undefined),
        `${s.name} is ${view.status} but ${want ? 'was' : 'was not'} asked for`
      );
      if (view.status === 'ready')
        demand(
          value === want && !view.old,
          `${s.name} says ready with the wrong result`
        );
      if (value !== undefined && value !== want)
        demand(view.old, `${s.name} shows an old result as if it were new`);
      if (view.status === 'failed')
        demand(
          view.error !== undefined,
          `${s.name} failed and does not say why`
        );
      if (view.status === 'failed' && want)
        demand(
          (freshTries.get(want) ?? 0) >= 2,
          `${s.name} gave up before its second try`
        );
    }
    // Work nobody wants must have been told to stop. "Told" is checked between turns, never mid-step.
    for (const g of goes) {
      if (g.over || g.signal.aborted) continue;
      demand(
        wanted.get(g.input.study) === g.input,
        `${g.input.study} is still working on something you moved past`
      );
      const home = STUDIES.find((s) => s.name === g.input.study)!.page;
      demand(
        leave === 'carryOn' || home === page,
        `${g.input.study} works on while its page is paused`
      );
    }
  };
  const countFailures = () => {
    freshTries = new Map();
    for (const g of goes)
      if (g.failed || timedOut.has(g))
        freshTries.set(g.input, (freshTries.get(g.input) ?? 0) + 1);
  };
  const timedOut = new Set<Go>();
  const advance = async (ms: number) => {
    const until = now + ms;
    for (;;) {
      await turn();
      countFailures();
      look();
      const due = [...timers]
        .filter((t) => t.at <= until)
        .sort((a, b) => a.at - b.at || a.order - b.order)[0];
      if (due === undefined || problem !== null) break;
      now = due.at;
      timers.delete(due);
      const alive = goes.filter((g) => !g.over && !g.signal.aborted);
      due.run();
      // The runner's own time limit is the only thing that aborts a job from a timer with nobody asking.
      for (const g of alive) if (g.signal.aborted && !g.over) timedOut.add(g);
    }
    now = until;
  };

  for (const op of ops) {
    if (op.op === 'ask') {
      const input: Input = { n: (asked += 1), study: op.study, jobs: op.jobs };
      wanted.set(op.study, input);
      runner.ask(op.study, input);
    } else if (op.op === 'retry') runner.retry(op.study);
    else if (op.op === 'go') runner.go((page = op.page));
    else if (op.op === 'leave') runner.setLeave((leave = op.leave));
    else if (op.op === 'close') {
      wanted.clear();
      runner.close();
    }
    await advance(op.op === 'wait' ? op.ms : 0);
    if (problem) return problem;
  }
  // Now leave it alone. Everything must arrive or say it failed, on each page you then look at.
  for (const p of [page, ...PAGES]) {
    runner.go((page = p));
    await advance(LIMIT * 2 * STUDIES.length + 1000);
    for (const s of STUDIES) {
      const { status } = runner.view(s.name);
      const due = s.page === page || leave === 'carryOn';
      if (due)
        demand(
          ['empty', 'ready', 'failed'].includes(status),
          `${s.name} never arrived and never failed: ${status}`
        );
    }
    if (problem) return problem;
  }
  return runner.facts().running.length === 0
    ? null
    : 'seats are still taken after everything is over';
}

/** The shortest script, found by leaving things out, that still breaks a promise. */
export async function shrink(
  createRunner: typeof CreateRunner,
  ops: Op[],
  seats: number
): Promise<Op[]> {
  let best = ops;
  for (
    let size = Math.ceil(best.length / 2);
    size >= 1;
    size = size === 1 ? 0 : Math.ceil(size / 2)
  ) {
    for (let i = 0; i < best.length; ) {
      const shorter = [...best.slice(0, i), ...best.slice(i + size)];
      if (
        shorter.length < best.length &&
        (await play(createRunner, shorter, seats)) !== null
      )
        best = shorter;
      else i += size;
    }
  }
  return best;
}

export async function fuzz(
  createRunner: typeof CreateRunner,
  from: number,
  runs: number
) {
  for (let seed = from; seed < from + runs; seed += 1) {
    const seats = 1 + (seed % 3);
    const ops = script(seed);
    const problem = await play(createRunner, ops, seats);
    if (problem !== null) return { seed, seats, problem, ops };
  }
  return null;
}
