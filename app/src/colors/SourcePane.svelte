<script lang="ts">
  import type { Snapshot } from '../picture.svelte.ts';

  let {
    now,
    over,
    choose,
  }: { now: Snapshot; over: boolean; choose: (f: FileList | null) => void } =
    $props();
  let canvas = $state<HTMLCanvasElement>();
  let input = $state<HTMLInputElement>();
  // The picture is drawn from the same decoded pixels the palette is made from.
  $effect(() => {
    const p = now.picture;
    if (!canvas || !p) return;
    canvas.width = p.width;
    canvas.height = p.height;
    canvas.getContext('2d')!.drawImage(p.bitmap, 0, 0);
  });
</script>

<div class="source">
  <input
    bind:this={input}
    type="file"
    accept="image/*"
    hidden
    onchange={(e) => {
      choose(e.currentTarget.files);
      e.currentTarget.value = ''; // so choosing the same file again opens it again
    }}
  />
  {#if now.picture}
    <button
      class="picture"
      class:over
      aria-label="Open another picture"
      title="Open another picture"
      onclick={() => input?.click()}
    >
      <canvas bind:this={canvas}></canvas>
    </button>
  {:else}
    <button
      class="empty"
      class:over
      class:busy={now.opening !== null}
      onclick={() => input?.click()}
    >
      Open a picture
    </button>
  {/if}
  {#if now.failed}
    <p class="trouble">Couldn't read {now.failed.name}.</p>
  {/if}
</div>

<style>
  .source {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 440px;
    flex-shrink: 0;
  }
  .picture {
    padding: 0;
    border: 0;
    display: block;
    cursor: copy;
  }
  canvas {
    display: block;
    max-width: 440px;
    max-height: 70vh;
    width: auto;
    height: auto;
  }
  .empty {
    height: 552px;
    border: 1px dashed var(--faint);
    color: var(--ink);
    font-size: 14px;
  }
  .busy {
    opacity: 0.5;
  }
  .over {
    outline: 2px solid var(--accent);
    outline-offset: 4px;
  }
  .trouble {
    color: var(--accent);
    margin: 0;
  }
</style>
