<script lang="ts">
  import { createPicture } from './picture.svelte.ts';
  import ColorsPage from './colors/ColorsPage.svelte';

  const picture = createPicture();
  // Pages that are not built yet are shown, but not as links.
  const later = ['Values', 'Grade', 'Batch', 'Exports'];
</script>

<header>
  <nav>
    <span class="name">Color Tool</span>
    <a class="here" href="./" aria-current="page">Colors</a>
    {#each later as page (page)}
      <span class="later" aria-disabled="true" title="Not built yet"
        >{page}</span
      >
    {/each}
  </nav>
  <span class="later" aria-disabled="true" title="Not built yet">Settings</span>
</header>
<main>
  <ColorsPage {picture} />
</main>

<style>
  header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    height: 65px;
    padding: 0 40px;
    border-bottom: 1px solid var(--ink);
  }
  nav {
    display: flex;
    align-items: baseline;
    gap: 24px;
  }
  .name {
    font: italic 400 22px var(--serif);
    padding-right: 16px;
  }
  .here {
    color: var(--accent);
  }
  .later {
    color: var(--faint);
    opacity: 0.6;
  }
  main {
    padding: 32px 40px 48px;
  }
</style>
