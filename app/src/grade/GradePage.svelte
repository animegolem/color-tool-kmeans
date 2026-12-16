<script lang="ts">
  import type { Palette, PictureStore } from '../picture.svelte.ts';
  import type { GradeStore } from './grade.svelte.ts';
  import type { Grade } from './grade.ts';
  import { createRenderer, type Renderer } from './render.ts';
  import { becomes, moved, offsetsFor } from './regrade.ts';
  import { hexOf, oklabToRgb } from './oklab.ts';
  import GradeWheel from './GradeWheel.svelte';
  import SourcePane from '../colors/SourcePane.svelte';

  let {
    picture,
    grade,
    over,
    pick,
  }: {
    picture: PictureStore;
    grade: GradeStore;
    over: boolean;
    pick: () => void;
  } = $props();
  const now = $derived(picture.now);
  const f = $derived(grade.facts);
  const offsets = $derived(grade.offsets);
  const palette = $derived(now.palette.value as Palette | undefined);
  const shares = $derived(
    palette && palette.setv === f.work.base
      ? palette.clusters.map((c) => c.share)
      : Array(f.work.centres.length / 3).fill(
          1 / Math.max(1, f.work.centres.length / 3)
        )
  );
  const K = $derived(f.work.centres.length / 3);
  const movedList = $derived(
    [...Array(K).keys()].filter((j) => moved(j, offsets))
  );

  let mode = $state<'one' | 'net'>('net');
  let reach = $state(0.12);
  const WIDTH = 402; // each picture, as drawn
  const DPR = Math.min(2, window.devicePixelRatio || 1);
  const fit = (w: number, h: number, max: number) => {
    const s = Math.min(1, max / w, (max * 1.4) / h);
    return [Math.round(w * s), Math.round(h * s)];
  };

  let before = $state<HTMLCanvasElement>();
  let after = $state<HTMLCanvasElement>();
  let renderer: Renderer | null = null;
  let broken = $state('');
  const thumbs = new WeakMap<Grade, string>();
  let thumbTick = $state(0);

  $effect(() => {
    const p = now.picture;
    if (!p || !before) return;
    const [w, h] = fit(p.width, p.height, WIDTH);
    before.width = w * DPR;
    before.height = h * DPR;
    before.style.width = `${w}px`;
    before
      .getContext('2d')!
      .drawImage(p.bitmap, 0, 0, before.width, before.height);
    original = before.toDataURL();
  });
  $effect(() => {
    const p = now.picture;
    if (!p || !after) return;
    try {
      renderer ??= createRenderer(after);
    } catch (error) {
      broken = String((error as Error).message ?? error);
      return;
    }
    // Saved versions are drawn small through the same renderer, then the work on top.
    const [tw, th] = fit(p.width, p.height, 64);
    for (const v of [...f.versions]) {
      if (thumbs.has(v) || v.pic !== p.pic) continue;
      renderer.draw(p.bitmap, tw * DPR, th * DPR, v.centres, offsetsFor(v));
      thumbs.set(v, after.toDataURL());
      thumbTick += 1;
    }
    const [w, h] = fit(p.width, p.height, WIDTH);
    after.style.width = `${w}px`;
    renderer.draw(p.bitmap, w * DPR, h * DPR, f.work.centres, offsets);
  });
  let original = $state('');
  const move = (centre: number) =>
    grade.apply({ type: 'move', centre, delta: [0, 0, 0], mode, reach });
  const hexAt = (j: number, C: Float32Array) =>
    hexOf(oklabToRgb([C[j * 3], C[j * 3 + 1], C[j * 3 + 2]]));
</script>

{#if !now.picture}
  <SourcePane {now} {over} {pick} />
{:else}
  <div class="page">
    <div class="pictures">
      <div class="pair">
        <button
          class="open"
          class:over
          aria-label="Open another picture"
          title="Open another picture"
          onclick={pick}
        >
          <canvas bind:this={before} aria-label="Before"></canvas>
        </button>
        {#if broken}
          <p class="trouble">Can't recolour here: {broken}.</p>
        {:else}
          <canvas bind:this={after} aria-label="After"></canvas>
        {/if}
      </div>
      <div class="rail">
        <button
          class="version"
          class:here={f.current === 0 && !grade.dirty}
          onclick={() => grade.apply({ type: 'choose', n: 0 })}
        >
          {#if original}<img src={original} alt="" />{/if}
          <span>Original</span>
        </button>
        {#each f.versions as v, i (i)}
          <button
            class="version"
            class:here={f.current === i + 1 && !grade.dirty}
            onclick={() => grade.apply({ type: 'choose', n: i + 1 })}
          >
            {#key thumbTick}<img src={thumbs.get(v) ?? ''} alt="" />{/key}
            <span>{i + 1}</span>
          </button>
        {/each}
        <button
          class="version save"
          disabled={!grade.dirty}
          onclick={() => grade.apply({ type: 'save' })}
        >
          <span class="plus">+</span>
          <span>Save</span>
        </button>
      </div>
    </div>

    <div class="controls">
      <div class="head">
        <div class="views">
          <span class="active">Polar</span>
          <span class="later" aria-disabled="true" title="Not built yet"
            >Curve</span
          >
        </div>
        {#if movedList.length}
          <button class="reset" onclick={() => grade.apply({ type: 'reset' })}
            >{movedList.length} moved · Reset</button
          >
        {/if}
      </div>
      {#if K}
        <GradeWheel
          centres={f.work.centres}
          {offsets}
          {shares}
          onstart={move}
          ondrag={(delta) => grade.apply({ type: 'adjust', delta })}
        />
      {:else}
        <div class="waiting"></div>
      {/if}
      <div class="row">
        <span class="label">Move</span>
        <button
          class:on={mode === 'one'}
          onclick={() => (mode = 'one')}
          title="Only this colour moves">one colour</button
        >
        <button
          class:on={mode === 'net'}
          onclick={() => (mode = 'net')}
          title="Nearby colours follow">as a net</button
        >
      </div>
      <label class="row" title="How far the net reaches">
        <span class="label">Reach</span>
        <input
          type="range"
          min="0.02"
          max="0.4"
          step="0.01"
          bind:value={reach}
          disabled={mode === 'one'}
        />
        <output>{reach.toFixed(2)}</output>
      </label>
      <ol class="modified">
        {#each movedList as j (j)}
          <li>
            <span class="swatch" style:background={hexAt(j, f.work.centres)}
            ></span>
            <span class="arrow">→</span>
            <span
              class="swatch"
              style:background={hexOf(becomes(j, f.work.centres, offsets))}
            ></span>
            <span class="n">{String(j + 1).padStart(2, '0')}</span>
            <b>modified</b>
            <span class="share">{((shares[j] ?? 0) * 100).toFixed(1)}%</span>
          </li>
        {/each}
      </ol>
      {#if K - movedList.length > 0 && movedList.length > 0}
        <span class="more">+ {K - movedList.length} more</span>
      {/if}
    </div>
  </div>
{/if}

<style>
  .page {
    display: flex;
    gap: 40px;
    align-items: flex-start;
  }
  .pictures {
    display: flex;
    flex-direction: column;
    gap: 20px;
    width: 820px;
    flex-shrink: 0;
  }
  .open {
    padding: 0;
    border: 0;
    cursor: copy;
  }
  .open.over {
    outline: 2px solid var(--accent);
    outline-offset: 4px;
  }
  canvas {
    display: block;
  }
  .pair {
    display: flex;
    gap: 16px;
    align-items: flex-start;
  }
  .rail {
    display: flex;
    gap: 12px;
    align-items: flex-end;
  }
  .version {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 0;
    border: 0;
    color: var(--muted);
    font-size: 12px;
    align-items: flex-start;
  }
  .version img {
    display: block;
    max-width: 64px;
    max-height: 90px;
  }
  .version.here img {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .version.here span {
    color: var(--accent);
  }
  .save .plus {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 64px;
    height: 64px;
    border: 1px dashed var(--faint);
    color: var(--accent);
    font-size: 22px;
  }
  .save:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .save span:last-child {
    color: var(--accent);
  }
  .controls {
    display: flex;
    flex-direction: column;
    gap: 12px;
    flex: 1;
    max-width: 500px;
  }
  .head {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding-bottom: 8px;
    border-bottom: 1px solid var(--rule);
  }
  .views {
    display: flex;
    gap: 14px;
    align-items: baseline;
  }
  .active {
    font: italic 600 23px var(--serif);
  }
  .later {
    font: italic 400 18px var(--serif);
    color: var(--faint);
    opacity: 0.6;
  }
  .reset {
    border: 0;
    padding: 0;
    color: var(--accent);
  }
  .waiting {
    height: 332px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    height: 30px;
  }
  .label {
    width: 64px;
    color: var(--muted);
    font-size: 12px;
  }
  .row button {
    font-size: 12px;
    padding: 4px 10px;
  }
  .row button.on {
    background: var(--ink);
    color: var(--paper);
    border-color: var(--ink);
  }
  .row input {
    flex: 1;
    accent-color: var(--ink);
  }
  .row output {
    width: 40px;
    text-align: right;
    font-size: 12px;
  }
  .modified {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  .modified li {
    display: flex;
    align-items: center;
    gap: 10px;
    height: 38px;
    border-bottom: 1px solid var(--rule-soft);
  }
  .swatch {
    width: 22px;
    height: 22px;
  }
  .arrow {
    color: var(--accent);
  }
  .n {
    width: 24px;
    padding-left: 6px;
    color: var(--muted);
  }
  b {
    flex: 1;
  }
  .more {
    color: var(--muted);
  }
  .trouble {
    color: var(--accent);
  }
</style>
