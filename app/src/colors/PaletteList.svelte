<script lang="ts">
  import type { Cluster } from '../palette.worker.ts';
  import { hex } from './colour.ts';

  let {
    clusters,
    selected,
    onselect,
  }: {
    clusters: Cluster[];
    selected: number | null;
    onselect: (i: number) => void;
  } = $props();
  const FIRST = 6;
  let all = $state(false);
  const rows = $derived(all ? clusters : clusters.slice(0, FIRST));
</script>

<ol>
  {#each rows as c, i (i)}
    <li class:selected={i === selected}>
      <button onclick={() => onselect(i)}>
        <span class="swatch" style:background={hex(c)}></span>
        <span class="n">{String(i + 1).padStart(2, '0')}</span>
        <span class="hex">{hex(c)}</span>
        <span class="lc"
          >L{Math.round(c.oklch[0] * 100)} C{c.oklch[1].toFixed(2)}</span
        >
        <span class="share">{(c.share * 100).toFixed(1)}%</span>
      </button>
    </li>
  {/each}
</ol>
{#if clusters.length > FIRST}
  <button class="more" onclick={() => (all = !all)}
    >{all ? 'Fewer' : `+ ${clusters.length - FIRST} more`}</button
  >
{/if}

<style>
  ol {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li button {
    display: flex;
    align-items: center;
    gap: 12px;
    width: 100%;
    height: 37px;
    padding: 0 8px;
    border: 0;
    border-bottom: 1px solid var(--rule-soft);
    text-align: left;
  }
  li.selected button {
    background: #efebe2;
  }
  .swatch {
    width: 24px;
    height: 24px;
    flex-shrink: 0;
  }
  .n {
    width: 22px;
    color: var(--muted);
  }
  .hex {
    flex: 1;
  }
  .lc {
    color: var(--muted);
    font-size: 12px;
  }
  .share {
    width: 52px;
    text-align: right;
  }
  .more {
    border: 0;
    padding: 10px 0 0;
    color: var(--muted);
  }
</style>
