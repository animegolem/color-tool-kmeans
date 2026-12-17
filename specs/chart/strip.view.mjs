// The strip's life, drawn from JobRunner.tla by /statechart. One job at a time keeps it under the chart budget.
const S = 'strip';
const HOME = 'colors';
export const title =
  'The life of the film strip, with one job at a time. Closing the picture ends it from anywhere';
export const state = (v) => {
  if (v.want[S] === 0) return 'Not wanted';
  if (v.shown[S] === v.want[S]) return 'On screen';
  if (v.fails[S] === 2) return 'Failed, and says so';
  if (v.running.some((j) => j.study === S && j.live))
    return v.fails[S] === 1 ? 'Being tried once more' : 'Being made';
  return v.page === HOME ? 'Waiting its turn' : 'Paused';
};
export const step = (action, from, to) => {
  const name = action.replace(/Any$/, '');
  const [was, is] = [state(from), state(to)];
  if (was === is) return null;
  if (name === 'Close') return null; // true from every state, so the title says it
  if (name === 'Retry') return 'you press Retry';
  if (name === 'Go')
    return is === 'Paused' ? 'you leave the page' : 'you come back';
  if (name === 'Ask')
    return is === 'Waiting its turn' && was !== 'Not wanted'
      ? 'something else goes first'
      : 'you ask for it';
  if (is === 'On screen')
    return was.startsWith('Being')
      ? 'it arrives'
      : 'it was already done, and arrives';
  if (is === 'Failed, and says so') return 'it fails again';
  if (name === 'Fail' && was === 'Being made') return 'it fails';
  if (is.startsWith('Being')) return 'a seat comes free';
  return name;
};
export const group = state;
export const colors = {
  'Not wanted': 'tan',
  'Waiting its turn': 'yellow',
  Paused: 'purple',
  'Being made': 'blue',
  'Being tried once more': 'orange',
  'On screen': 'teal',
  'Failed, and says so': 'pink',
};
