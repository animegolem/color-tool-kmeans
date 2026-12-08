// The Job Runner's brain (SPEC.org, ADR-0003). Pure: facts and an event in, new facts out. No clock, no workers.
// It is specs/JobRunner.tla written in TypeScript, name for name. plan.test.ts walks every state of both and compares.
//
// There is no queue. The facts are what is wanted, what has arrived and what is running. After every event, reconcile()
// works out from those what should be running.

/** One thing a page shows: a palette, a strip, a notan. A lower rank goes first. */
export type Study = {
  readonly name: string;
  readonly page: string;
  readonly rank: number;
};
export type Policy = {
  readonly studies: readonly Study[];
  /** How many jobs may run at once, counting ones still stopping. */
  readonly seats: number;
  /** What happens to a page's work when you leave it. */
  readonly leave: 'pause' | 'carryOn';
};
export type Job = {
  readonly id: number;
  readonly study: string;
  readonly ver: number;
  readonly live: boolean;
};
export type Counts = Readonly<Record<string, number>>;
export type Facts = {
  readonly page: string;
  /** The version wanted of each study; 0 is none. Versions only go up. */
  readonly want: Counts;
  /** The version on screen; 0 is none. An older one stays up until the new one arrives. */
  readonly shown: Counts;
  /** How often the wanted version has failed. At TRIES it is over, until the user retries. */
  readonly fails: Counts;
  /** Sorted by id. live: false means it was told to stop and still holds its seat. */
  readonly running: readonly Job[];
  readonly next: number;
};
export type Event =
  | { type: 'ask'; study: string }
  | { type: 'retry'; study: string }
  | { type: 'go'; page: string }
  | { type: 'close' }
  | { type: 'finished' | 'failed' | 'stopped'; id: number };

/** The first go, and one more by itself. */
export const TRIES = 2;

export function assert(ok: boolean, what: string): asserts ok {
  if (!ok) throw new Error(`Job Runner: ${what}`);
}

const none = (policy: Policy): Counts =>
  Object.fromEntries(policy.studies.map((s) => [s.name, 0]));

export function start(policy: Policy, page: string): Facts {
  assert(
    Number.isInteger(policy.seats) && policy.seats >= 1,
    'needs at least one seat'
  );
  assert(
    new Set(policy.studies.map((s) => s.rank)).size === policy.studies.length,
    'ranks must differ'
  );
  return {
    page,
    want: none(policy),
    shown: none(policy),
    fails: none(policy),
    running: [],
    next: 1,
  };
}

/** Wanted, not on screen, not given up on, and not paused; most urgent first. */
export function needed(policy: Policy, f: Omit<Facts, 'next'>): Study[] {
  const here = (s: Study) => s.page === f.page;
  return policy.studies
    .filter(
      (s) =>
        f.want[s.name] !== 0 &&
        f.shown[s.name] !== f.want[s.name] &&
        f.fails[s.name] < TRIES
    )
    .filter((s) => policy.leave === 'carryOn' || here(s))
    .sort((a, b) => Number(here(b)) - Number(here(a)) || a.rank - b.rank);
}

function reconcile(policy: Policy, f: Facts): Facts {
  const chosen = needed(policy, f).slice(0, policy.seats);
  const running: Job[] = f.running.map((job) => {
    const still =
      chosen.some((s) => s.name === job.study) && job.ver === f.want[job.study];
    return job.live && !still ? { ...job, live: false } : job;
  });
  for (const study of chosen) {
    if (running.length >= policy.seats) break;
    if (running.some((job) => job.live && job.study === study.name)) continue;
    let id = 1;
    while (running.some((job) => job.id === id)) id += 1;
    running.push({
      id,
      study: study.name,
      ver: f.want[study.name],
      live: true,
    });
  }
  assert(running.length <= policy.seats, 'more jobs than seats');
  return { ...f, running: running.sort((a, b) => a.id - b.id) };
}

/** The one way the facts change. */
export function step(policy: Policy, f: Facts, event: Event): Facts {
  if (event.type === 'ask') {
    assert(event.study in f.want, `no study called ${event.study}`);
    const want = { ...f.want, [event.study]: f.next };
    return reconcile(policy, {
      ...f,
      want,
      fails: { ...f.fails, [event.study]: 0 },
      next: f.next + 1,
    });
  }
  if (event.type === 'retry') {
    if (f.fails[event.study] !== TRIES) return f;
    return reconcile(policy, { ...f, fails: { ...f.fails, [event.study]: 0 } });
  }
  if (event.type === 'go') return reconcile(policy, { ...f, page: event.page });
  if (event.type === 'close') {
    return reconcile(policy, {
      ...f,
      want: none(policy),
      shown: none(policy),
      fails: none(policy),
    });
  }

  const job = f.running.find((j) => j.id === event.id);
  assert(job !== undefined, `job ${event.id} is not running`);
  const wanted = f.want[job.study] === job.ver;
  const rest: Facts = { ...f, running: f.running.filter((j) => j !== job) };
  // Only the version decides whether a result is wanted, not whether the job had been told to stop.
  if (event.type === 'finished') {
    return reconcile(
      policy,
      wanted ? { ...rest, shown: { ...f.shown, [job.study]: job.ver } } : rest
    );
  }
  assert(
    job.live === (event.type === 'failed'),
    `job ${event.id} cannot have ${event.type}`
  );
  if (event.type === 'stopped' || !wanted) return reconcile(policy, rest);
  return reconcile(policy, {
    ...rest,
    fails: { ...f.fails, [job.study]: f.fails[job.study] + 1 },
  });
}
