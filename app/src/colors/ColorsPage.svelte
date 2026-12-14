<script lang="ts">
  import type { PictureStore } from '../picture.svelte.ts';
  import type { Palette } from '../picture.svelte.ts';
  import SourcePane from './SourcePane.svelte';
  import HueChroma from './HueChroma.svelte';
  import HueLightness from './HueLightness.svelte';
  import PaletteList from './PaletteList.svelte';
  import SettingsPane from './SettingsPane.svelte';

  let { picture }: { picture: PictureStore } = $props();
  const now = $derived(picture.now);
  const palette = $derived(now.palette.value as Palette | undefined);
  // The old palette stays up while a new one is made, faded 25% toward the paper, at once (Golem, 2026-12-08).
  const old = $derived(now.palette.old);
  let selected = $state<number | null>(null);
  $effect(() => {
    if (palette && selected !== null && selected >= palette.clusters.length)
      selected = null;
  });

  const choose = (files: FileList | File[] | null | undefined) => {
    if (files && files.length) picture.open(files);
  };
  let over = $state(false);
</script>

<svelte:window
  ondragover={(e) => {
    e.preventDefault();
    over = true;
  }}
  ondragleave={(e) => {
    if (!e.relatedTarget) over = false;
  }}
  ondrop={(e) => {
    e.preventDefault();
    over = false;
    choose(e.dataTransfer?.files);
  }}
  onpaste={(e) => choose(e.clipboardData?.files)}
/>

<div class="page">
  <SourcePane {now} {over} {choose} />
  {#if now.picture}
    <div class="figures" class:old>
      <section>
        <h2>Hue &amp; chroma</h2>
        <HueChroma
          clusters={palette?.clusters ?? []}
          {selected}
          onselect={(i) => (selected = i)}
        />
      </section>
      <section>
        <h2>Hue &amp; lightness</h2>
        <HueLightness
          clusters={palette?.clusters ?? []}
          {selected}
          onselect={(i) => (selected = i)}
        />
      </section>
    </div>
    <div class="side">
      <section class:old>
        <h2>Palette</h2>
        {#if now.palette.status === 'failed'}
          <p class="trouble">
            Couldn't make the palette. <button onclick={picture.retry}
              >Retry</button
            >
          </p>
        {:else}
          <PaletteList
            clusters={palette?.clusters ?? []}
            {selected}
            onselect={(i) => (selected = i)}
          />
        {/if}
      </section>
      <SettingsPane settings={now.facts.settings} onchange={picture.set} />
    </div>
  {/if}
</div>

<style>
  .page {
    display: flex;
    gap: 40px;
    align-items: flex-start;
  }
  .figures {
    display: flex;
    flex-direction: column;
    gap: 28px;
    width: 420px;
    flex-shrink: 0;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 32px;
    flex: 1;
    min-width: 340px;
    max-width: 460px;
  }
  section h2 {
    padding-bottom: 8px;
    border-bottom: 1px solid var(--rule);
  }
  .old {
    opacity: 0.75;
  }
  .trouble {
    color: var(--accent);
  }
</style>
