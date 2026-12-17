<script lang="ts">
  import type { Lab } from './oklab.ts';
  import { hexOf } from './oklab.ts';
  import { becomes, moved } from './regrade.ts';
  import { CHROMA_RING } from '../colors/colour.ts';

  let {
    centres,
    offsets,
    shares,
    onstart,
    ondrag,
  }: {
    centres: Float32Array;
    offsets: Float32Array;
    shares: number[];
    /** A drag has really begun: make its move, and say its id. */
    onstart: (centre: number) => number;
    ondrag: (id: number, delta: Lab) => void;
  } = $props();
  const SIZE = 320;
  const C = SIZE / 2;
  const R = C - 14;
  const S = R / CHROMA_RING; // screen pixels per unit of a and b
  const K = $derived(centres.length / 3);
  // The wheel is the a, b plane seen as hue and chroma: a to the right, b up.
  const x = (j: number, off: Float32Array) =>
    C + (centres[j * 3 + 1] + off[j * 3 + 1]) * S;
  const y = (j: number, off: Float32Array) =>
    C - (centres[j * 3 + 2] + off[j * 3 + 2]) * S;
  const none = $derived(new Float32Array(centres.length));
  const order = $derived(
    [...Array(K).keys()].sort((a, b) => shares[b] - shares[a])
  );
  /** A press on a dot. It becomes a move only once the pointer has moved: a click moves nothing. */
  let drag: { j: number; x0: number; y0: number; id: number | null } | null =
    null;
  const STILL = 3; // pixels

  function down(e: PointerEvent, j: number) {
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag = { j, x0: e.clientX, y0: e.clientY, id: null };
  }
  function move(e: PointerEvent) {
    if (!drag) return;
    const [dx, dy] = [e.clientX - drag.x0, e.clientY - drag.y0];
    if (drag.id === null && Math.hypot(dx, dy) < STILL) return;
    drag.id ??= onstart(drag.j);
    ondrag(drag.id, [0, dx / S, -dy / S]);
  }
  const up = () => (drag = null);
</script>

<svg
  width={SIZE}
  height={SIZE}
  viewBox="0 0 {SIZE} {SIZE}"
  role="img"
  aria-label="Hue and chroma: drag a colour to move it"
>
  {#each [1, 2 / 3, 1 / 3] as ring (ring)}
    <circle cx={C} cy={C} r={R * ring} fill="none" stroke="var(--rule)" />
  {/each}
  <line x1={C - R} y1={C} x2={C + R} y2={C} stroke="var(--rule)" />
  <line x1={C} y1={C - R} x2={C} y2={C + R} stroke="var(--rule)" />
  {#each order as j (j)}
    {#if moved(j, offsets)}
      <circle
        cx={x(j, none)}
        cy={y(j, none)}
        r={3 + Math.sqrt(shares[j]) * 30}
        fill="none"
        stroke="var(--faint)"
        stroke-dasharray="3 3"
      />
      <line
        x1={x(j, none)}
        y1={y(j, none)}
        x2={x(j, offsets)}
        y2={y(j, offsets)}
        stroke="var(--accent)"
      />
    {/if}
  {/each}
  {#each order as j (j)}
    <circle
      class="dot"
      cx={x(j, offsets)}
      cy={y(j, offsets)}
      r={3 + Math.sqrt(shares[j]) * 30}
      fill={hexOf(becomes(j, centres, offsets))}
      stroke={moved(j, offsets) ? 'var(--accent)' : 'none'}
      stroke-width="1.5"
      role="slider"
      tabindex="-1"
      aria-valuenow={j}
      aria-label="colour {j + 1}"
      onpointerdown={(e) => down(e, j)}
      onpointermove={move}
      onpointerup={up}
      onpointercancel={up}
    />
  {/each}
</svg>

<style>
  svg {
    display: block;
    margin: 12px auto 0;
    touch-action: none;
  }
  .dot {
    cursor: grab;
  }
  .dot:active {
    cursor: grabbing;
  }
</style>
