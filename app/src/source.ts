// Which picture is on screen, and what is wanted for it. Pure: facts and an event in, facts and orders out.
// It is specs/Source.tla written in TypeScript, name for name; source.test.ts walks every state of both and compares.
//
// Pictures are numbered in the order they are opened. Only the newest one asked for can go on screen. A new picture
// closes the old one's work before asking for its own, so a palette never sits under a picture it was not made from.
// A changed setting asks again and leaves the old palette up, shown old, until the new one arrives.

export type Settings = {
  /** How many colours to find. */
  readonly colours: number;
  /** How many of the largest colours to leave out, such as a sky. Always fewer than colours. */
  readonly skipLargest: number;
  /** Colours closer than this (OKLab distance) are merged. */
  readonly mergeClose: number;
};
export const COLOURS_MAX = 100;
export const MERGE_MAX = 0.1;
export const DEFAULT_SETTINGS: Settings = {
  colours: 12,
  skipLargest: 0,
  mergeClose: 0,
};

export type Facts = {
  /** The picture on screen, 0 for none. */
  readonly shown: number;
  /** The picture being decoded that is still wanted, 0 for none. */
  readonly opening: number;
  /** The last picture opened, if it could not be read. */
  readonly failed: { readonly pic: number; readonly why: string } | null;
  readonly settings: Settings;
  /** Goes up with every change of settings. */
  readonly setv: number;
  /** How many pictures have been opened; the next one is opens + 1. */
  readonly opens: number;
};
export type Event =
  | { type: 'open' }
  | { type: 'decoded'; pic: number }
  | { type: 'unreadable'; pic: number; why: string }
  | { type: 'set'; settings: Settings };
/** What the shell must do. In this order. */
export type Order =
  | { type: 'decode'; pic: number }
  | { type: 'drop'; pic: number }
  | { type: 'close' }
  | { type: 'ask'; pic: number; setv: number; settings: Settings };

export function assert(ok: boolean, what: string): asserts ok {
  if (!ok) throw new Error(`Source: ${what}`);
}

export const start = (settings: Settings = DEFAULT_SETTINGS): Facts => ({
  shown: 0,
  opening: 0,
  failed: null,
  settings: checked(settings),
  setv: 1,
  opens: 0,
});

/** Settings within their bounds. Out-of-range values are a caller's mistake, not something to repair. */
function checked(s: Settings): Settings {
  assert(
    Number.isInteger(s.colours) && s.colours >= 1 && s.colours <= COLOURS_MAX,
    `colours ${s.colours}`
  );
  assert(
    Number.isInteger(s.skipLargest) &&
      s.skipLargest >= 0 &&
      s.skipLargest < s.colours,
    `skip ${s.skipLargest}`
  );
  assert(
    s.mergeClose >= 0 && s.mergeClose <= MERGE_MAX,
    `merge ${s.mergeClose}`
  );
  return s;
}

export function step(
  f: Facts,
  event: Event
): { facts: Facts; orders: Order[] } {
  if (event.type === 'open') {
    const pic = f.opens + 1;
    // The decode being replaced is told to stop. If it answers anyway, the answer is dropped below.
    const orders: Order[] = f.opening ? [{ type: 'drop', pic: f.opening }] : [];
    return {
      facts: { ...f, opening: pic, failed: null, opens: pic },
      orders: [...orders, { type: 'decode', pic }],
    };
  }
  if (event.type === 'set') {
    const settings = checked(event.settings);
    const setv = f.setv + 1;
    const orders: Order[] = f.shown
      ? [{ type: 'ask', pic: f.shown, setv, settings }]
      : [];
    return { facts: { ...f, settings, setv }, orders };
  }
  assert(
    event.pic >= 1 && event.pic <= f.opens,
    `picture ${event.pic} was never opened`
  );
  if (event.pic !== f.opening)
    return { facts: f, orders: [{ type: 'drop', pic: event.pic }] };
  if (event.type === 'unreadable') {
    return {
      facts: { ...f, opening: 0, failed: { pic: event.pic, why: event.why } },
      orders: [],
    };
  }
  const was = f.shown;
  const facts = { ...f, shown: event.pic, opening: 0 };
  assert(facts.shown > was, 'a picture went back');
  const orders: Order[] = was ? [{ type: 'drop', pic: was }] : [];
  return {
    facts,
    orders: [
      ...orders,
      { type: 'close' },
      { type: 'ask', pic: event.pic, setv: f.setv, settings: f.settings },
    ],
  };
}
