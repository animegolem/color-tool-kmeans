<script lang="ts">
  import { COLOURS_MAX, MERGE_MAX, type Settings } from '../source.ts';

  let {
    settings,
    onchange,
  }: { settings: Settings; onchange: (s: Settings) => void } = $props();
  // Skip largest always stays below Colours: lowering Colours pulls it down with it.
  const change = (next: Partial<Settings>) => {
    const s = { ...settings, ...next };
    onchange({ ...s, skipLargest: Math.min(s.skipLargest, s.colours - 1) });
  };
</script>

<section>
  <h2>Settings</h2>
  <label>
    <span>Colours</span>
    <input
      type="range"
      min="1"
      max={COLOURS_MAX}
      step="1"
      value={settings.colours}
      oninput={(e) => change({ colours: e.currentTarget.valueAsNumber })}
    />
    <output>{settings.colours}</output>
  </label>
  <label title="Leave out the largest colours, such as a sky">
    <span>Skip largest</span>
    <input
      type="range"
      min="0"
      max={Math.max(0, settings.colours - 1)}
      step="1"
      value={settings.skipLargest}
      disabled={settings.colours < 2}
      oninput={(e) => change({ skipLargest: e.currentTarget.valueAsNumber })}
    />
    <output>{settings.skipLargest}</output>
  </label>
  <label title="Merge colours closer than this">
    <span>Merge close</span>
    <input
      type="range"
      min="0"
      max={MERGE_MAX}
      step="0.01"
      value={settings.mergeClose}
      oninput={(e) => change({ mergeClose: e.currentTarget.valueAsNumber })}
    />
    <output>{settings.mergeClose.toFixed(2)}</output>
  </label>
</section>

<style>
  h2 {
    padding-bottom: 8px;
    border-bottom: 1px solid var(--rule);
    margin-bottom: 14px;
  }
  label {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 30px;
  }
  span {
    width: 110px;
    flex-shrink: 0;
  }
  input {
    flex: 1;
    accent-color: var(--ink);
  }
  output {
    width: 40px;
    text-align: right;
  }
</style>
