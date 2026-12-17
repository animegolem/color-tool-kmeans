// Moving colour on the Grade page. Pure: facts and an event in, facts out. It is specs/Grade.tla in TypeScript;
// grade.test.ts walks every state of both and compares.
//
// A grade is a list of moves made on a fixed set of centres (the palette colours it started from), so a later palette
// cannot scramble it. A grade with no moves follows the newest palette. Saved versions never change, and their numbers
// are never reused. Choosing a version while the work has unsaved moves saves the work first. Reset is the one
// deliberate discard. A new picture starts again.
import type { Lab } from './oklab.ts';

export type Move = {
  readonly id: number;
  /** The centre that was dragged. */
  readonly centre: number;
  /** How far it was dragged, in OKLab. */
  readonly delta: Lab;
  /** one: only that centre moves. net: nearer centres follow more, by exp(-d^2 / reach^2). */
  readonly mode: 'one' | 'net';
  readonly reach: number;
};
export type Grade = {
  readonly pic: number;
  /** The palette the grade was made on: its version, 0 for none yet. */
  readonly base: number;
  /** That palette's centres in OKLab, packed L, a, b. Empty when base is 0. */
  readonly centres: Float32Array;
  /** Each centre's share of the picture, from the same palette, for drawing dots and percentages. */
  readonly shares: Float32Array;
  readonly moves: readonly Move[];
};
export type Facts = {
  readonly pic: number;
  /** The newest palette for the picture, and its centres. */
  readonly palv: number;
  readonly centres: Float32Array;
  readonly shares: Float32Array;
  readonly work: Grade;
  /** Version n is versions[n - 1]. */
  readonly versions: readonly Grade[];
  /** The version the work started from, 0 for the original. */
  readonly current: number;
  /** Moves made so far; the next move's id is made + 1. */
  readonly made: number;
};
export type Event =
  | { type: 'picture'; pic: number }
  | {
      type: 'palette';
      pic: number;
      palv: number;
      centres: Float32Array;
      shares: Float32Array;
    }
  | {
      type: 'move';
      centre: number;
      delta: Lab;
      mode: Move['mode'];
      reach: number;
    }
  /** The drag that made move id goes on. Ignored if that move is no longer the work's last. */
  | { type: 'adjust'; id: number; delta: Lab }
  | { type: 'save' }
  | { type: 'choose'; n: number }
  | { type: 'reset' };

export function assert(ok: boolean, what: string): asserts ok {
  if (!ok) throw new Error(`Grade: ${what}`);
}
const NONE = new Float32Array(0);
const original = (
  pic: number,
  base: number,
  centres: Float32Array,
  shares: Float32Array
): Grade => ({ pic, base, centres, shares, moves: [] });

export const start = (pic = 0): Facts => ({
  pic,
  palv: 0,
  centres: NONE,
  shares: NONE,
  work: original(pic, 0, NONE, NONE),
  versions: [],
  current: 0,
  made: 0,
});

/** Two grades are the same when they are the same picture, base and moves. */
export const same = (a: Grade, b: Grade) =>
  a.pic === b.pic &&
  a.base === b.base &&
  a.moves.length === b.moves.length &&
  a.moves.every((m, i) => m === b.moves[i]);
const startOf = (f: Facts) =>
  f.current === 0
    ? original(f.pic, f.work.base, f.work.centres, f.work.shares)
    : f.versions[f.current - 1];
export const dirty = (f: Facts) => !same(f.work, startOf(f));

export function step(f: Facts, e: Event): Facts {
  switch (e.type) {
    case 'picture':
      assert(e.pic > f.pic, 'pictures only go forward');
      return { ...start(e.pic), made: f.made };
    case 'palette': {
      // A palette for another picture, or older than one already here, is not this grade's business.
      if (e.pic !== f.pic || e.palv <= f.palv) return f;
      assert(
        e.centres.length > 0 && e.centres.length % 3 === 0,
        'a palette has centres'
      );
      assert(
        e.shares.length * 3 === e.centres.length,
        'a share for each centre'
      );
      const follow = f.work.moves.length === 0 && f.current === 0;
      const work = follow
        ? original(f.pic, e.palv, e.centres, e.shares)
        : f.work;
      return { ...f, palv: e.palv, centres: e.centres, shares: e.shares, work };
    }
    case 'move': {
      assert(f.work.base !== 0, 'a move needs centres');
      assert(
        e.centre >= 0 && e.centre < f.work.centres.length / 3,
        `no centre ${e.centre}`
      );
      assert(e.reach > 0, 'reach must be positive');
      const move: Move = {
        id: f.made + 1,
        centre: e.centre,
        delta: e.delta,
        mode: e.mode,
        reach: e.reach,
      };
      return {
        ...f,
        made: move.id,
        work: { ...f.work, moves: [...f.work.moves, move] },
      };
    }
    case 'adjust': {
      // A drag goes on: its move changes. Only the move this drag made, and never one already saved.
      // If the work changed under the drag (another version, a new picture), the drag has nothing left to move.
      const last = f.work.moves.at(-1);
      if (last === undefined || last.id !== e.id) return f;
      assert(!startOf(f).moves.includes(last), 'a saved move cannot change');
      const moves = [...f.work.moves.slice(0, -1), { ...last, delta: e.delta }];
      return { ...f, work: { ...f.work, moves } };
    }
    case 'save':
      if (!dirty(f)) return f;
      return {
        ...f,
        versions: [...f.versions, f.work],
        current: f.versions.length + 1,
      };
    case 'choose': {
      assert(e.n >= 0 && e.n <= f.versions.length, `no version ${e.n}`);
      const kept = dirty(f) ? [...f.versions, f.work] : f.versions;
      const work =
        e.n === 0
          ? original(f.pic, f.palv, f.centres, f.shares)
          : kept[e.n - 1];
      return { ...f, versions: kept, current: e.n, work };
    }
    case 'reset':
      return {
        ...f,
        work: original(f.pic, f.palv, f.centres, f.shares),
        current: 0,
      };
  }
}
