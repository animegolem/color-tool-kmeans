// The Grade page's hands: follows the picture on screen and its palettes, and turns drags into moves.
import type { Palette, PictureStore } from '../picture.svelte.ts';
import { dirty, start, step, type Event, type Facts } from './grade.ts';
import { offsetsFor } from './regrade.ts';

export function createGrade(picture: PictureStore) {
  let facts = $state.raw<Facts>(start());
  const apply = (e: Event) => (facts = step(facts, e));

  picture.listen((now) => {
    const shown = now.facts.shown;
    if (shown > facts.pic) apply({ type: 'picture', pic: shown });
    const p = now.palette.value as Palette | undefined;
    // Only a current palette for this picture; an old one (fading) is not a new base.
    if (
      p &&
      p.pic === facts.pic &&
      now.palette.status === 'ready' &&
      p.setv > facts.palv
    ) {
      const centres = new Float32Array(p.clusters.flatMap((c) => c.oklab));
      const shares = new Float32Array(p.clusters.map((c) => c.share));
      apply({ type: 'palette', pic: p.pic, palv: p.setv, centres, shares });
    }
  });

  return {
    get facts() {
      return facts;
    },
    get offsets() {
      return offsetsFor(facts.work);
    },
    get dirty() {
      return dirty(facts);
    },
    apply,
  };
}
export type GradeStore = ReturnType<typeof createGrade>;
