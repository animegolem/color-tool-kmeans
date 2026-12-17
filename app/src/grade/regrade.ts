// The recolouring: a pure function of (centres, offsets, softness). Every pixel moves by a soft blend of the offsets
// of the centres near it, in OKLab. render.ts does this on the GPU; regradeRef is the same sum, for checking it.
import type { Grade } from './grade.ts';
import { oklabToRgb, type Lab } from './oklab.ts';

/** How far a centre's pull reaches, in OKLab. From the spike, where it was the default. */
export const SOFTNESS = 0.04;

/** Each centre's offset, from the grade's moves, in order. Distances are measured between the original centres. */
export function offsetsFor({ centres, moves }: Grade): Float32Array {
  const K = centres.length / 3;
  const off = new Float32Array(K * 3);
  for (const m of moves) {
    for (let j = 0; j < K; j += 1) {
      let w = j === m.centre ? 1 : 0;
      if (m.mode === 'net' && j !== m.centre) {
        const d2 =
          (centres[j * 3] - centres[m.centre * 3]) ** 2 +
          (centres[j * 3 + 1] - centres[m.centre * 3 + 1]) ** 2 +
          (centres[j * 3 + 2] - centres[m.centre * 3 + 2]) ** 2;
        w = Math.exp(-d2 / (m.reach * m.reach));
      }
      for (let t = 0; t < 3; t += 1) off[j * 3 + t] += w * m.delta[t];
    }
  }
  return off;
}

export function regradeRef(
  lab: Lab,
  C: Float32Array,
  OFF: Float32Array,
  softness = SOFTNESS
): Lab {
  const K = C.length / 3;
  const invS2 = 1 / (softness * softness);
  const d2 = (j: number) =>
    (lab[0] - C[j * 3]) ** 2 +
    (lab[1] - C[j * 3 + 1]) ** 2 +
    (lab[2] - C[j * 3 + 2]) ** 2;
  let dmin = Infinity;
  for (let j = 0; j < K; j += 1) dmin = Math.min(dmin, d2(j));
  const s: Lab = [0, 0, 0];
  let wsum = 0;
  for (let j = 0; j < K; j += 1) {
    const w = Math.exp(-(d2(j) - dmin) * invS2); // relative to the nearest, so never all zero
    for (let t = 0; t < 3; t += 1) s[t] += w * OFF[j * 3 + t];
    wsum += w;
  }
  return [lab[0] + s[0] / wsum, lab[1] + s[1] / wsum, lab[2] + s[2] / wsum];
}

/** The colour a centre becomes: what the recolouring does to it, which soft blending makes differ from centre + offset. */
export function becomes(j: number, C: Float32Array, OFF: Float32Array) {
  return oklabToRgb(regradeRef([C[j * 3], C[j * 3 + 1], C[j * 3 + 2]], C, OFF));
}
/** Moved by at least this much (OKLab distance, about a just-noticeable difference) counts as moved. */
export const SEEN = 0.01;
/** Has this centre been moved enough to see? A net moves far colours by tiny amounts that do not count. */
export const moved = (j: number, OFF: Float32Array) =>
  Math.hypot(OFF[j * 3], OFF[j * 3 + 1], OFF[j * 3 + 2]) >= SEEN;
