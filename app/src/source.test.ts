// Is source.ts the same machine as specs/Source.tla? Walk every state the code can reach within the model's bounds,
// with the palette work kept abstract exactly as the model keeps it, and compare the total with TLC's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  start,
  step,
  type Event,
  type Facts,
  type Order,
  type Settings,
} from './source.ts';

const MAX_OPENS = 3;
const MAX_SETTINGS = 2;
const TLC_STATES = 726; // from `node specs/check.mjs`; if the model changes, this changes with it

type Ask = { pic: number; set: number };
type Node = {
  f: Facts;
  decoding: number[]; // decodes that have not answered, wanted or not
  palette: Ask | null; // the palette on screen
  asked: Ask[]; // palette requests that may still answer
};
const settingsFor = (setv: number): Settings => ({
  colours: 10 + setv,
  skipLargest: 0,
  mergeClose: 0,
});
const key = (n: Node) =>
  JSON.stringify([
    n.f.shown,
    n.f.opening,
    n.f.failed?.pic ?? 0,
    n.f.setv,
    n.f.opens,
    n.decoding,
    n.palette,
    n.asked,
  ]);

function apply(n: Node, event: Event): Node {
  const { facts, orders } = step(n.f, event);
  let { decoding, palette, asked } = n;
  if (event.type === 'decoded' || event.type === 'unreadable')
    decoding = decoding.filter((p) => p !== event.pic);
  for (const order of orders as Order[]) {
    if (order.type === 'decode') decoding = [...decoding, order.pic].sort();
    if (order.type === 'close') palette = null;
    if (order.type === 'ask') {
      assert.deepEqual(
        order.settings,
        settingsFor(order.setv),
        'asked with the settings of its own version'
      );
      const ask = { pic: order.pic, set: order.setv };
      if (!asked.some((a) => a.pic === ask.pic && a.set === ask.set))
        asked = [...asked, ask];
    }
  }
  asked = [...asked].sort((a, b) => a.pic - b.pic || a.set - b.set);
  return { f: facts, decoding, palette, asked };
}

function moves(n: Node): Node[] {
  const out: Node[] = [];
  if (n.f.opens < MAX_OPENS) out.push(apply(n, { type: 'open' }));
  if (n.f.setv - 1 < MAX_SETTINGS)
    out.push(apply(n, { type: 'set', settings: settingsFor(n.f.setv + 1) }));
  for (const pic of n.decoding) {
    out.push(apply(n, { type: 'decoded', pic }));
    out.push(apply(n, { type: 'unreadable', pic, why: 'not a picture' }));
  }
  for (const r of n.asked) {
    // A palette answers. Only one for the picture and settings on screen goes on screen (the Job Runner's rule).
    const palette = r.pic === n.f.shown && r.set === n.f.setv ? r : n.palette;
    out.push({ ...n, palette, asked: n.asked.filter((a) => a !== r) });
  }
  return out;
}

function checkState(n: Node) {
  if (n.palette) assert.equal(n.palette.pic, n.f.shown, 'PaletteIsThisPicture');
  if (n.f.failed) assert.equal(n.f.failed.pic, n.f.opens, 'FailureIsCurrent');
}
function checkStep(from: Node, to: Node) {
  if (to.f.shown !== from.f.shown)
    assert.ok(
      to.f.shown > from.f.shown && to.f.shown === to.f.opens,
      'NewestWins'
    );
  if (to.f.failed && !from.f.failed)
    assert.equal(to.f.shown, from.f.shown, 'FailureKeepsPicture');
}

test(`every state of source.ts within the model's bounds: ${TLC_STATES}, as in specs/Source.tla`, () => {
  const first: Node = {
    f: start(settingsFor(1)),
    decoding: [],
    palette: null,
    asked: [],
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

test('settings out of bounds are refused, not repaired', () => {
  const f = start();
  assert.throws(
    () =>
      step(f, {
        type: 'set',
        settings: { colours: 4, skipLargest: 4, mergeClose: 0 },
      }),
    /skip/
  );
  assert.throws(
    () =>
      step(f, {
        type: 'set',
        settings: { colours: 0, skipLargest: 0, mergeClose: 0 },
      }),
    /colours/
  );
  assert.throws(() => step(f, { type: 'decoded', pic: 1 }), /never opened/);
});
