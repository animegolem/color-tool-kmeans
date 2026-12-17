<script lang="ts">
  import type { Cluster } from '../palette.worker.ts';
  import { dot, hex } from './colour.ts';

  let {
    clusters,
    selected,
    onselect,
  }: {
    clusters: Cluster[];
    selected: number | null;
    onselect: (i: number) => void;
  } = $props();
  const W = 420;
  const H = 220;
  const PAD = 14;
  // Hue runs left to right, lightness bottom to top.
  const at = ([lightness, , hue]: Cluster['oklch']) => ({
    x: PAD + (hue / 360) * (W - 2 * PAD),
    y: PAD + (1 - lightness) * (H - 2 * PAD),
  });
  const order = $derived(
    clusters
      .map((_, i) => i)
      .sort((a, b) => clusters[b].share - clusters[a].share)
  );
</script>

<svg
  width={W}
  height={H}
  viewBox="0 0 {W} {H}"
  role="img"
  aria-label="Hue and lightness"
>
  {#each [PAD, H / 2, H - PAD] as y (y)}
    <line x1={PAD} y1={y} x2={W - PAD} y2={y} stroke="var(--rule)" />
  {/each}
  {#each order as i (i)}
    {@const p = at(clusters[i].oklch)}
    <circle
      cx={p.x}
      cy={p.y}
      r={dot(clusters[i].share, 26)}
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
      r={dot(clusters[selected].share, 26) + 5}
      fill="none"
      stroke="var(--accent)"
      stroke-width="1.5"
    />
  {/if}
</svg>

<style>
  svg {
    display: block;
    margin-top: 12px;
  }
  circle[role='button'] {
    cursor: pointer;
  }
</style>
