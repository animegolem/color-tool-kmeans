// Is plan.ts the same machine as specs/JobRunner.tla? Walk every state plan.ts can reach within the model's bounds, and
// compare the total with the one TLC reports. Also check the model's rules in every one of those states.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  needed,
  start,
  step,
  TRIES,
  type Event,
  type Facts,
  type Policy,
} from './plan.ts';

const studies = [
  { name: 'palette', page: 'colors', rank: 1 },
  { name: 'notan', page: 'values', rank: 2 },
  { name: 'strip', page: 'colors', rank: 3 },
];
const MAX_ASKS = 4;
const MAX_MOVES = 2;

// From `node specs/check.mjs`. If the model changes, these change with it.
const TLC_STATES = [
  { leave: 'pause', seats: 1, states: 34485 },
  { leave: 'pause', seats: 2, states: 152396 },
  { leave: 'carryOn', seats: 1, states: 31269 },
  { leave: 'carryOn', seats: 2, states: 107520 },
] as const;

// asks, moves and blink are the model's own bookkeeping: its bounds, and the mark that makes a failure a visible step.
type Node = { f: Facts; asks: number; moves: number; blink: boolean };

function moves(policy: Policy, n: Node): Node[] {
  const out: Node[] = [];
  const go = (event: Event, change: Partial<Node> = {}) =>
    out.push({ ...n, ...change, f: step(policy, n.f, event) });
  for (const s of policy.studies) {
    if (s.page !== n.f.page || n.asks === MAX_ASKS) continue;
    go({ type: 'ask', study: s.name }, { asks: n.asks + 1 });
    if (n.f.want[s.name] !== 0 && n.f.fails[s.name] === TRIES)
      go({ type: 'retry', study: s.name }, { asks: n.asks + 1 });
  }
  if (n.moves < MAX_MOVES) {
    go(
      { type: 'go', page: n.f.page === 'colors' ? 'values' : 'colors' },
      { moves: n.moves + 1 }
    );
    if (Object.values(n.f.want).some((v) => v !== 0))
      go({ type: 'close' }, { moves: n.moves + 1 });
  }
  for (const job of n.f.running) {
    go({ type: 'finished', id: job.id });
    if (job.live) go({ type: 'failed', id: job.id }, { blink: !n.blink });
    else go({ type: 'stopped', id: job.id });
  }
  return out;
}

function checkRules(policy: Policy, f: Facts) {
  const need = needed(policy, f).map((s) => s.name);
  const live = f.running.filter((j) => j.live);
  const waiting = need.filter((s) => !live.some((j) => j.study === s));
  const here = (s: string) =>
    policy.studies.find((x) => x.name === s)!.page === f.page;
  assert.ok(f.running.length <= policy.seats, 'WorkIsBounded');
  assert.ok(
    live.every((j) => need.includes(j.study) && j.ver === f.want[j.study]),
    'NoStaleWork'
  );
  assert.equal(
    new Set(live.map((j) => j.study)).size,
    live.length,
    'NoDoubleWork'
  );
  assert.ok(
    waiting.length === 0 || f.running.length === policy.seats,
    'NothingForgotten'
  );
  if (live.some((j) => !here(j.study))) {
    assert.ok(
      waiting.filter(here).length <= f.running.length - live.length,
      'OnScreenFirst'
    );
  }
}

for (const { leave, seats, states } of TLC_STATES) {
  test(`every state, leaving a page: ${leave}, ${seats} at once: ${states}, as in the model`, () => {
    const policy: Policy = { studies, seats, leave };
    const first: Node = {
      f: start(policy, 'colors'),
      asks: 0,
      moves: 0,
      blink: false,
    };
    const seen = new Set([JSON.stringify(first)]);
    let frontier = [first];
    while (frontier.length) {
      const next: Node[] = [];
      for (const node of frontier) {
        checkRules(policy, node.f);
        for (const to of moves(policy, node)) {
          const key = JSON.stringify(to);
          if (seen.has(key)) continue;
          seen.add(key);
          assert.ok(
            seen.size <= states,
            `more states than the model's ${states}`
          );
          next.push(to);
        }
      }
      frontier = next;
    }
    assert.equal(seen.size, states);
  });
}
