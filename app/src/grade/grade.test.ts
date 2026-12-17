// Is grade.ts the same machine as specs/Grade.tla? Walk every state it can reach within the model's bounds and compare
// the total with TLC's. Check the model's rules at every state and step on the way.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  dirty,
  same,
  start,
  step,
  type Event,
  type Facts,
  type Grade,
} from './grade.ts';

const MAX_PICTURES = 2;
const MAX_PALETTES = 2;
const MAX_MOVES = 3;
const MAX_CHOICES = 3;
const TLC_STATES = 3776; // from `node specs/check.mjs`; if the model changes, this changes with it

type Node = {
  f: Facts;
  discard: boolean;
  pictures: number;
  palettes: number;
  choices: number;
};
const centresFor = (palv: number) =>
  new Float32Array([0.5 + palv / 10, 0.1, 0.1, 0.3, -0.1, 0.05]);
const SHARES = new Float32Array([0.6, 0.4]);
const grade = (g: Grade) => [g.pic, g.base, g.moves.map((m) => m.id)];
const key = (n: Node) =>
  JSON.stringify([
    n.f.pic,
    n.f.palv,
    grade(n.f.work),
    n.f.versions.map(grade),
    n.f.current,
    n.discard,
    n.pictures,
    n.palettes,
    n.f.made,
    n.choices,
  ]);

function moves(n: Node): Node[] {
  const out: Node[] = [];
  const go = (e: Event, change: Partial<Node> = {}) =>
    out.push({ ...n, discard: false, ...change, f: step(n.f, e) });
  const { f } = n;
  if (n.palettes < MAX_PALETTES)
    go(
      {
        type: 'palette',
        pic: f.pic,
        palv: f.palv + 1,
        centres: centresFor(f.palv + 1),
        shares: SHARES,
      },
      { palettes: n.palettes + 1 }
    );
  if (f.made < MAX_MOVES && f.work.base !== 0)
    go({
      type: 'move',
      centre: f.made % 2,
      delta: [0, 0.02, 0],
      mode: 'one',
      reach: 0.1,
    });
  if (dirty(f)) go({ type: 'save' });
  if (n.choices < MAX_CHOICES)
    for (let k = 0; k <= f.versions.length; k += 1)
      go({ type: 'choose', n: k }, { choices: n.choices + 1 });
  if (
    !same(f.work, {
      pic: f.pic,
      base: f.palv,
      centres: f.centres,
      shares: f.shares,
      moves: [],
    })
  )
    go({ type: 'reset' }, { discard: true });
  if (n.pictures < MAX_PICTURES)
    go(
      { type: 'picture', pic: f.pic + 1 },
      { pictures: n.pictures + 1, discard: true }
    );
  return out;
}

const prefix = (a: Grade, b: Grade) =>
  a.moves.length <= b.moves.length &&
  a.moves.every((m, i) => m.id === b.moves[i].id);
function checkState({ f }: Node) {
  assert.ok(
    f.work.pic === f.pic && f.versions.every((v) => v.pic === f.pic),
    'GradeIsThisPicture'
  );
  assert.ok(f.work.moves.length === 0 || f.work.base !== 0, 'MovesHaveCentres');
}
function checkStep(a: Node, b: Node) {
  if (b.f.pic === a.f.pic) {
    assert.ok(
      b.f.versions.length >= a.f.versions.length,
      'SavedNeverChange: a version went away'
    );
    a.f.versions.forEach((v, i) =>
      assert.ok(b.f.versions[i] === v, 'SavedNeverChange')
    );
  }
  if (dirty(a.f) && !b.discard) {
    const kept =
      b.f.work === a.f.work ||
      (b.f.work.base === a.f.work.base && prefix(a.f.work, b.f.work));
    assert.ok(
      kept || b.f.versions.some((v) => same(v, a.f.work)),
      'NoWorkLost'
    );
  }
  if (
    b.f.pic === a.f.pic &&
    a.f.work.moves.length > 0 &&
    prefix(a.f.work, b.f.work)
  )
    assert.equal(b.f.work.base, a.f.work.base, 'MovedStaysPut');
}

test(`every state of grade.ts within the model's bounds: ${TLC_STATES}, as in specs/Grade.tla`, () => {
  const first: Node = {
    f: start(1),
    discard: false,
    pictures: 1,
    palettes: 0,
    choices: 0,
  };
  const seen = new Set([key(first)]);
  let frontier = [first];
  while (frontier.length) {
    const next: Node[] = [];
    for (const node of frontier) {
      checkState(node);
      for (const to of moves(node)) {
        checkStep(node, to);
        const k = key(to);
        if (seen.has(k)) continue;
        seen.add(k);
        assert.ok(
          seen.size <= TLC_STATES,
          `more states than the model's ${TLC_STATES}`
        );
        next.push(to);
      }
    }
    frontier = next;
  }
  assert.equal(seen.size, TLC_STATES);
});

test('a drag changes only its own move, never a saved one', () => {
  let f = step(start(1), {
    type: 'palette',
    pic: 1,
    palv: 1,
    centres: centresFor(1),
    shares: SHARES,
  });
  f = step(f, {
    type: 'move',
    centre: 0,
    delta: [0, 0.01, 0],
    mode: 'one',
    reach: 0.1,
  });
  f = step(f, { type: 'adjust', id: 1, delta: [0, 0.05, 0] });
  assert.deepEqual(f.work.moves[0].delta, [0, 0.05, 0]);
  f = step(f, { type: 'save' });
  assert.throws(
    () => step(f, { type: 'adjust', id: 1, delta: [0, 0.1, 0] }),
    /saved move/
  );
  // A drag whose move is gone (a new picture came mid-drag) changes nothing.
  const g = step(f, { type: 'picture', pic: 2 });
  assert.equal(step(g, { type: 'adjust', id: 1, delta: [0, 0.1, 0] }), g);
  assert.throws(
    () =>
      step(start(1), {
        type: 'move',
        centre: 0,
        delta: [0, 0, 0],
        mode: 'one',
        reach: 0.1,
      }),
    /centres/
  );
});
