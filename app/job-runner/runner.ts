// The Job Runner's hands. plan.ts decides; this starts, stops and times the jobs it names, and keeps their results.
// Nothing else in the app starts work.
import {
  assert,
  start,
  step,
  TRIES,
  type Event,
  type Facts,
  type Policy,
} from './plan.ts';

export type Tools<Input> = {
  input: Input;
  /** Aborts when the job must stop. Settle soon after; a result that is ready anyway may still be returned. */
  signal: AbortSignal;
  /** What this job saved before it was paused, if it was. */
  saved: unknown;
  /** Keep finished pieces, so a paused job carries on instead of starting over. */
  save: (pieces: unknown) => void;
};
export type Work = (tools: Tools<unknown>) => Promise<unknown>;
export type Clock = { after: (ms: number, run: () => void) => () => void };
export type Options = Policy & {
  page: string;
  work: Readonly<Record<string, Work>>;
  /** A job still going after this long has failed. */
  limitMs: number;
  /** A job that has not settled this long after being told to stop gives up its seat anyway. */
  stopMs: number;
  clock?: Clock;
};
export type View = {
  /** The last result that arrived, or undefined. */
  value: unknown;
  /** What the current job has finished so far, if it saves pieces. */
  pieces: unknown;
  /** The value is for something older than what is wanted now: show it dimmed. */
  old: boolean;
  status: 'empty' | 'working' | 'paused' | 'ready' | 'failed';
  error: unknown;
};

const realClock: Clock = {
  after: (ms, run) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
  },
};

export function createRunner(options: Options) {
  const { work, limitMs, stopMs, clock = realClock } = options;
  let policy: Policy = {
    studies: options.studies,
    seats: options.seats,
    leave: options.leave,
  };
  let facts: Facts = start(policy, options.page);
  // maker is the newest job for this study: only it may save pieces, so one on its way out can't undo its successor's.
  type Cell = {
    input: unknown;
    value: unknown;
    error: unknown;
    saved: unknown;
    maker: AbortController | null;
  };
  const blank = (): Cell => ({
    input: undefined,
    value: undefined,
    error: undefined,
    saved: undefined,
    maker: null,
  });
  const cells = new Map<string, Cell>(
    policy.studies.map((s) => [s.name, blank()])
  );
  const seats = new Map<
    number,
    { halt: () => void; cancelTimer: () => void }
  >();
  const listeners = new Set<() => void>();
  for (const s of policy.studies)
    assert(s.name in work, `no work for ${s.name}`);

  function apply(event: Event) {
    const before = facts;
    facts = step(policy, facts, event);
    for (const job of facts.running) {
      const was = before.running.find((j) => j.id === job.id);
      const same =
        was !== undefined &&
        was.study === job.study &&
        was.ver === job.ver &&
        seats.has(job.id);
      if (!same) begin(job.id, job.study, job.ver);
      else if (was.live && !job.live) seats.get(job.id)!.halt();
    }
    tell();
  }

  function tell() {
    for (const listener of [...listeners]) listener();
  }

  function begin(id: number, study: string, ver: number) {
    assert(!seats.has(id), `seat ${id} is taken`);
    const abort = new AbortController();
    const cell = cells.get(study)!;
    cell.maker = abort;
    const wanted = () => facts.want[study] === ver;
    let over = false;
    let halted = false;
    let late: Error | null = null;
    const end = (
      type: 'finished' | 'failed' | 'stopped',
      keep: () => void = () => {}
    ) => {
      if (over) return;
      over = true;
      seats.get(id)!.cancelTimer();
      seats.delete(id);
      if (wanted()) keep();
      apply({ type, id });
    };
    // A job told to stop has not failed, whatever it says on the way out.
    const lose = (error: unknown) => {
      if (halted) end('stopped');
      else
        end('failed', () =>
          Object.assign(cell, { error: late ?? error, saved: undefined })
        );
    };
    // Ask it to stop, and hold its seat until it has, or until stopMs is up.
    const stop = () => {
      abort.abort();
      seats.get(id)!.cancelTimer();
      seats.get(id)!.cancelTimer = clock.after(stopMs, () => lose(undefined));
    };
    const halt = () => {
      halted = true;
      if (late === null) stop();
    };
    const timeUp = () => {
      late = new Error(`took longer than ${limitMs} ms`);
      stop();
    };
    seats.set(id, { halt, cancelTimer: clock.after(limitMs, timeUp) });
    const tools: Tools<unknown> = {
      input: cell.input,
      signal: abort.signal,
      saved: cell.saved,
      save: (pieces) => {
        if (over || !wanted() || cell.maker !== abort) return;
        cell.saved = pieces;
        tell();
      },
    };
    // Start on a fresh turn, so a job can never settle inside the step that started it.
    Promise.resolve()
      .then(() => work[study](tools))
      .then(
        (value) =>
          end('finished', () =>
            Object.assign(cell, { value, error: undefined, saved: undefined })
          ),
        lose
      );
  }

  return {
    /** The user wants this study for a new input: a new picture, a new moment, a new setting. */
    ask(study: string, input: unknown) {
      Object.assign(cells.get(study)!, {
        input,
        error: undefined,
        saved: undefined,
      });
      apply({ type: 'ask', study });
    },
    retry: (study: string) => apply({ type: 'retry', study }),
    go: (page: string) => apply({ type: 'go', page }),
    close() {
      for (const name of cells.keys()) cells.set(name, blank());
      apply({ type: 'close' });
    },
    /** Change what happens to a page's work when you leave it. */
    setLeave(leave: Policy['leave']) {
      policy = { ...policy, leave };
      apply({ type: 'go', page: facts.page });
    },
    view(study: string): View {
      const { value, error, saved } = cells.get(study)!;
      const want = facts.want[study];
      const ready = want !== 0 && facts.shown[study] === want;
      const live = facts.running.some((j) => j.live && j.study === study);
      const here =
        policy.studies.find((s) => s.name === study)!.page === facts.page;
      const given = facts.fails[study] === TRIES;
      const status =
        want === 0
          ? 'empty'
          : ready
            ? 'ready'
            : given
              ? 'failed'
              : live || here || policy.leave === 'carryOn'
                ? 'working'
                : 'paused';
      return {
        value,
        pieces: saved,
        old: value !== undefined && !ready,
        status,
        error: given ? error : undefined,
      };
    },
    facts: () => facts,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
export type Runner = ReturnType<typeof createRunner>;
