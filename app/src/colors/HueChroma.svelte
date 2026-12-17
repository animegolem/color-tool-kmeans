<script lang="ts">
  import type { Cluster } from '../palette.worker.ts';
  import { CHROMA_RING, dot, hex } from './colour.ts';

  let {
    clusters,
    selected,
    onselect,
  }: {
    clusters: Cluster[];
    selected: number | null;
    onselect: (i: number) => void;
  } = $props();
  const SIZE = 340;
  const C = SIZE / 2;
  const R = C - 14;
  // Hue is the angle, counter-clockwise from the right; chroma is the distance from the middle.
  const at = ([, chroma, hue]: Cluster['oklch']) => {
    const r = (Math.min(chroma, CHROMA_RING) / CHROMA_RING) * R;
    const a = (hue * Math.PI) / 180;
    return { x: C + r * Math.cos(a), y: C - r * Math.sin(a) };
  };
  // Largest drawn first, so small colours stay on top and can be clicked.
  const order = $derived(
    clusters
      .map((_, i) => i)
      .sort((a, b) => clusters[b].share - clusters[a].share)
  );
</script>

<svg
  width={SIZE}
  height={SIZE}
  viewBox="0 0 {SIZE} {SIZE}"
  role="img"
  aria-label="Hue and chroma"
>
  {#each [1, 2 / 3, 1 / 3] as ring (ring)}
    <circle cx={C} cy={C} r={R * ring} fill="none" stroke="var(--rule)" />
  {/each}
  <line x1={C - R} y1={C} x2={C + R} y2={C} stroke="var(--rule)" />
  <line x1={C} y1={C - R} x2={C} y2={C + R} stroke="var(--rule)" />
  {#each order as i (i)}
    {@const p = at(clusters[i].oklch)}
    <circle
      cx={p.x}
      cy={p.y}
      r={dot(clusters[i].share, 34)}
      fill={hex(clusters[i])}
      role="button"
      tabindex="-1"
      aria-label={hex(clusters[i])}
      onclick={() => onselect(i)}
      onkeydown={() => {}}
    />
  {/each}
  {#if selected !== null && clusters[selected]}
    {@const p = at(clusters[selected].oklch)}
    <circle
      cx={p.x}
      cy={p.y}
      r={dot(clusters[selected].share, 34) + 5}
      fill="none"
      stroke="var(--accent)"
      stroke-width="1.5"
    />
  {/if}
</svg>

<style>
  svg {
    display: block;
    margin: 12px auto 0;
  }
  circle[role='button'] {
    cursor: pointer;
  }
</style>
