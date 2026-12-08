// The strip's life, drawn from JobRunner.tla by /statechart. One job at a time keeps it under the chart budget.
const S = 'strip';
const jobs = (v) => v.running.filter((j) => j.study === S);
export const title =
  'The life of one study (the film strip), with one job at a time';
export const state = (v) => {
  const live = jobs(v).some((j) => j.live);
  if (v.want[S] === 0) return 'Not wanted';
  if (v.shown[S] === v.want[S]) return 'On screen';
  if (v.failed[S] === v.want[S]) return 'Failed, and says so';
  return live ? 'Being made' : 'Waiting its turn';
};
const key = (v) => state(v);
export const step = (a, f, t) => {
  const n = a.replace(/Any$/, '');
  const mine = key(f) !== key(t);
  if (!mine) return null;
  const to = key(t);
  if (n === 'Close') return 'you close the picture';
  if (n === 'Retry') return 'you press Retry';
  if (n === 'Ask')
    return key(f) === 'Being made'
      ? 'something more urgent is asked for'
      : 'you ask for it';
  if (n === 'Go')
    return to === 'Waiting its turn'
      ? 'you go to a page with work of its own'
      : 'you come back';
  if (to === 'On screen')
    return key(f) === 'Waiting its turn'
      ? 'it was already done, and arrives'
      : 'it arrives';
  if (to === 'Failed, and says so') return 'it fails';
  if (to === 'Being made') return 'a seat comes free';
  return n;
};
export const group = (v) => key(v);
export const colors = {
  'Not wanted': 'tan',
  'Waiting its turn': 'yellow',
  'Being made': 'blue',
  'On screen': 'teal',
  'Failed, and says so': 'pink',
};
