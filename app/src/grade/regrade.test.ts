import assert from 'node:assert/strict';
import { test } from 'node:test';
import { start, step } from './grade.ts';
import { rgbToOklab, oklabToRgb } from './oklab.ts';
import { becomes, moved, offsetsFor, regradeRef } from './regrade.ts';

const red = rgbToOklab(200, 55, 45);
const blue = rgbToOklab(45, 90, 200);
const C = new Float32Array([...red, ...blue]);
const on = (f: ReturnType<typeof start>) =>
  step(f, {
    type: 'palette',
    pic: 1,
    palv: 1,
    centres: C,
    shares: new Float32Array([0.6, 0.4]),
  });

test('no moves change nothing', () => {
  const g = on(start(1)).work;
  const OFF = offsetsFor(g);
  assert.deepEqual(oklabToRgb(regradeRef(red, C, OFF)), [200, 55, 45]);
  assert.equal(moved(0, OFF) || moved(1, OFF), false);
});

test('one colour moves its own colour only; the other stays within a level', () => {
  const f = step(on(start(1)), {
    type: 'move',
    centre: 0,
    delta: [0, -0.1, 0.05],
    mode: 'one',
    reach: 0.1,
  });
  const OFF = offsetsFor(f.work);
  const want = oklabToRgb([red[0], red[1] - 0.1, red[2] + 0.05]);
  becomes(0, C, OFF).forEach((v, i) =>
    assert.ok(Math.abs(v - want[i]) <= 1, `${v} vs ${want[i]}`)
  );
  becomes(1, C, OFF).forEach((v, i) =>
    assert.ok(Math.abs(v - [45, 90, 200][i]) <= 1)
  );
  assert.ok(moved(0, OFF) && !moved(1, OFF));
});

test('as a net, a far colour hardly follows and a near one follows more', () => {
  const near = rgbToOklab(205, 60, 50);
  const C3 = new Float32Array([...red, ...near, ...blue]);
  let f = step(start(1), {
    type: 'palette',
    pic: 1,
    palv: 1,
    centres: C3,
    shares: new Float32Array([0.4, 0.3, 0.3]),
  });
  f = step(f, {
    type: 'move',
    centre: 0,
    delta: [0, 0, 0.1],
    mode: 'net',
    reach: 0.12,
  });
  const OFF = offsetsFor(f.work);
  assert.ok(
    OFF[3 + 2] > 0.09 && OFF[6 + 2] < 0.01,
    `near ${OFF[5]}, far ${OFF[8]}`
  );
});
