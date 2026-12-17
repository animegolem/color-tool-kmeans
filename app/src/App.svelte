<script lang="ts">
  import { createPicture } from './picture.svelte.ts';
  import { createGrade } from './grade/grade.svelte.ts';
  import ColorsPage from './colors/ColorsPage.svelte';
  import GradePage from './grade/GradePage.svelte';

  const picture = createPicture();
  const grade = createGrade(picture);
  // The page is in the address after #, so a reload keeps it, on a website and in the desktop app alike.
  const PAGES = ['colors', 'grade'] as const;
  type Page = (typeof PAGES)[number];
  const read = (): Page =>
    (PAGES as readonly string[]).includes(location.hash.slice(2))
      ? (location.hash.slice(2) as Page)
      : 'colors';
  let page = $state<Page>(read());
  const later = ['Values', 'Batch', 'Exports'];

  const choose = (files: FileList | File[] | null | undefined) => {
    if (files && files.length) picture.open(files);
  };
  let over = $state(false);
  let input = $state<HTMLInputElement>();
  /** Open the file dialog. One input for every page, so any page can open a picture. */
  const pick = () => input?.click();
</script>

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

<svelte:window
  onhashchange={() => (page = read())}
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

<header>
  <nav>
    <span class="name">Color Tool</span>
    <a
      href="#/colors"
      class:here={page === 'colors'}
      aria-current={page === 'colors' ? 'page' : undefined}>Colors</a
    >
    {#each later.slice(0, 1) as name (name)}
      <span class="later" aria-disabled="true" title="Not built yet"
        >{name}</span
      >
    {/each}
    <a
      href="#/grade"
      class:here={page === 'grade'}
      aria-current={page === 'grade' ? 'page' : undefined}>Grade</a
    >
    {#each later.slice(1) as name (name)}
      <span class="later" aria-disabled="true" title="Not built yet"
        >{name}</span
      >
    {/each}
  </nav>
  <span class="later" aria-disabled="true" title="Not built yet">Settings</span>
</header>
<main>
  {#if page === 'colors'}
    <ColorsPage {picture} {over} {pick} />
  {:else}
    <GradePage {picture} {grade} {over} {pick} />
  {/if}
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
  a {
    color: var(--muted);
    text-decoration: none;
  }
  a.here {
    color: var(--accent);
    text-decoration: underline;
  }
  .later {
    color: var(--faint);
    opacity: 0.6;
  }
  main {
    padding: 32px 40px 48px;
  }
</style>
