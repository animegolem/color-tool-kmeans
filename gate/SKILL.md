---
name: color-tool-state-machines
description: Acceptance gate for every implicit state machine in Color Tool (analysis, video decode and strip, Batch, media library, paste, Values scrubber, preferences, the native frame prune). Use before accepting any change to tauri-app/src/lib stores, runners, views or bridges, for "does this break a race", "verify the state machines", or when a token, debounce, $effect, cancel or retry changes.
---

# Color Tool state-machine gate

Tests here check the orders someone thought of. This gate checks every order inside a stated bound, then replays the same rules on the real code. It is the acceptance gate for those rules: a change that adds a new violation does not pass.

`SEMANTIC-MODEL.md` is the map of the state, its transitions and dependencies, and all known findings. Read it when a result surprises you.

## When to run it

Run it if your change touches anything in the coverage record below, or adds any of: a token or `AbortController`, a `setTimeout` debounce, a `$effect` that starts work, a store written after an `await`, a retry, or a new caller of `setFile`, `appendFile`, `removeFile`, `switchToFile`, `switchToVideo`, `togglePin` or `setVideoState`.

## Run it

```sh
gate/verify
```

Run it from the repo root. The gate was recovered into the repo on 2026-12-08; the app it covers is 1.x (`tauri-app/`), and its 36 findings are 2.0's checklist (`SPEC.org`).

That takes about 30 seconds. It needs Java 11 or later, `rustc`, and `npm ci` already run in `tauri-app/`. TLC is pinned at `tools/tla2tools.jar` (1.7.4, sha256 checked on every run). Options:

| Option | Use |
| --- | --- |
| `--root <checkout>` | Check another worktree or copy. It must have `tauri-app/node_modules` |
| `--only <name>` | One machine, while you iterate: `colors`, `values`, `batch`, `video`, `strip`, `seek`, `library`, `scrubber`, `ingest`, `prefs`, `worker`, `native`. An unknown name is an error. Its pass line says it is not a gate verdict |
| `--mutants` | Also show every check can still fail, and every model rule holds under its proposed fix (a few minutes). Run before moving the sync commit |

Results land in `out/`: `latest.json`, and `<Spec>.<Rule>.trace.txt` for each rule TLC broke.

## Read the verdict

| Verdict | Exit | Means | Do this |
| --- | --- | --- | --- |
| `GATE: PASS, with N known findings` | 0 | Nothing new, inside what the next line names: bounded models, real code on happy-dom with native calls mocked, one Rust function. The findings in `baseline.json` still reproduce | Accept, as far as this gate goes. It says nothing about WebKit, real media or FFmpeg |
| `GATE: FAIL` | 1 | A rule that held has broken. **Your change is the suspect**. This wins over every other verdict | Read the steps; fix the code. Never edit the rule to go green |
| `GATE: BASELINE OUT OF DATE` | 2 | A known finding no longer reproduces, in model and code | If you meant to fix it, finish "Retire a finding". If not, you changed behaviour by accident: find out why |
| `GATE: ERROR` | 3 | The model and the code disagree, or a tool failed. **The result cannot be trusted**. Also the expected state midway through retiring a finding, and any `SUSPECT` result: a finding reported gone beside a crash in the same spec file | See below |

**A real bug or a modeling error?** Believe the code leg over the model leg. Replay the steps of a TLC trace against the real code, one step per action, as a `finding()` or `hold()` in `harness/`. If the replay shows the bug, it is real. If it does not, the model is wrong until you show otherwise; correct the spec against the cited line. Check the model's atomicity first:

- One action is one synchronous JS segment.
- A store `.set` and all its subscribers are one action.
- Every `await` resumption, timer fire and `$effect` flush is its own action.
- `$effect`s flush in a microtask, so nothing but another effect can run while one is due: all other actions carry the `Settled` guard in specs with effects.
- `AbortController` only changes the check after an await. Native work does not stop.

**Read every TLC result with `/statechart`.** It gives each violation as its shortest path in plain words, and when a model passes it draws how the system moves between states. Give it the spec and a view module, as in `flows/src/`. `flows/FLOWS.md` holds the five major user flows, already charted.

To use `/statechart` on a gate spec, give it one rule at a time, the constants from `checks.json`, the `Variant` constant set to `"asis"`, and deadlock checking off, because a token budget deadlocks at its bound. Most gate specs are over its chart budget, so it reports the shortest bug path rather than a whole chart. `/statechart` is invoked by the user, so an agent cannot call it directly: ask Golem to run it, or read `out/<Spec>.<Rule>.trace.txt`, which has the same path with less polish.

For drift after merges and refactors that skipped this gate, run `/maintain-formal-verification-skill`.

## Change the behaviour on purpose

1. Change the code.
2. Update the matching action in `specs/*.tla`, keeping the file and line citation true.
3. Update or add the check in `harness/`, and its broken variant in `mutants.json`.
4. Run `./verify --mutants`. A rule never seen to fail proves nothing.
5. Move `syncCommit` below only after confirming the specs describe the code at the new commit.

## Retire a finding

1. Fix the code. The replay in `harness/` now fails with `FINDING-GONE`, and exit is 3 because the model still shows the old path.
2. Change the spec's action to match the fix, so TLC no longer finds the path. Its `Fixed` branch shows one working shape.
3. In `checks.json`, set that rule to `"expect": "hold"` and give it a `"mutant"`.
4. Convert the `finding()` replay to a `hold()` with the same assertion, renamed `H-…`, and add its broken variant in `mutants.json`.
5. Delete the entry from `baseline.json`, then run `./verify --mutants`.

## Add a machine

Write a small spec with tiny constants (two of anything is usually enough: a third image kept one model running past ten minutes, where two finish in seconds). Cite the code on each action. Keep every value TLC compares of one kind: integers with integers, model values with model values. TLC refuses to compare a string with a number. Add each rule to `checks.json` as a hold or a finding, drive the real module in `harness/`, and prove each check against a broken variant. Add the machine's name to `MACHINES` and `specOf` in `verify.mjs`, its files to the coverage record, and a claim to `GRADIENT.json`.

Two harness traps that cost time here:
- `console` is silenced in `harness/setup-mocks.ts`, so an error the app catches and logs disappears. When a check sees nothing happen, un-silence `console.error` in a scratch copy of the spec first.
- Svelte's `$state` proxies plain objects, so a stand-in for a DOM element must be a class instance, as the real element is. Otherwise writes go to the proxy and never reach your object.

## Scope, in house tiers

The label is `GRADIENT.json` beside this file, checked with the house checker (`python3 -I ~/agent-folder/skills-library/house/formal-verification/checks/gradient_check.py GRADIENT.json`). Its position is **asserted**, the meet of the claims below: the prose map is only read, and one hold is sampled. The verdict's own legs are classically verified (bounded, about the models) and tested (the real code, mocked world). Regenerate the label with `python3 -I tools/label.py` after a clean `./verify --mutants`; it also rewrites `MANIFEST.sha256`.

**Classically verified, bounded, about the models only.** TLC 1.7.4 checks 42 rules across 9 models in every ordering of the listed actions, inside the bounds in `checks.json`: two of each thing, token budgets 4 to 8, a queue of 3, three pastes, five strip ids. With `--mutants`, each of the 15 model holds is seen to break under a broken variant, and every rule is seen to hold under the model's proposed fix. The bridge from the models to the code is the code leg below, so it is tested, nothing stronger.

**Tested, on the real code in a mocked world.** 44 holds and 36 replays. All but four run the real TypeScript and the real Svelte 5 effects under `happy-dom` 14.12.3, with every native call a deferred promise that the test resolves. The other four (`H-N1` to `H-N3`, `F-N1`) run the real `prune_sibling_pngs`, cut from `ffmpeg.rs` at run time, in a Rust unit test. 43 of the 44 holds are seen to fail on a broken copy of the real code (`mutants.json`). The exception is `H-L4`, which cannot fail on `main` and was seen failing on the held IMP-208 tree. Ten holds are positive controls, so a replay that expects nothing to happen cannot pass because the wiring broke.

**Sampled.** `H-L1` uses fast-check: 300 runs, seed 20261109, sequences of up to 24 library operations over three stills and one video. The operations are `setFile`, `appendFile`, `removeFile`, `switchToFile`, `togglePin` and `clearFile`. It never generates `switchToVideo` or its 150 ms timer, any passage of time, a mounted view, a second video, or two entries with one id and different paths.

**Asserted.** `SEMANTIC-MODEL.md` sections 1 to 3 and 4.4, `flows/FLOWS.md`, and every clause of a `baseline.json` harm line marked "inferred", "reasoned" or "read, not replayed". These come from reading the code: cleanup-Color_Tool_K-Means, 2026-11-09.

**Trusted, not checked.**
- Native commands complete or fail once.
- Svelte's microtask flush order.
- One view is mounted at a time.
- The event order of a real `<video>` element. In `F-K1` and `F-K2` the test picks the order.

**Second reader.** Genga (Review Lead) read F-C1, F-V1, the F-L2 click path and the prune against the code, replayed F-C1, F-V1, F-C2 and F-L2, and second-read the F-L2 delta. Nothing else has had a second reader, and **no finding has been seen in the running app**.

**Not covered.** Drag and layout state (EPIC-027 replaces that shell), the zoom overlay, real media in WebKit, FFmpeg itself, the value cache, and artifact ownership on disk beyond the frame prune. See `SEMANTIC-MODEL.md` section 5. A pass covers the models and the replays, not the whole app.

## Coverage record

| Rules | Code |
| --- | --- |
| `ColorsAnalysis.*`, `H-C*`, `F-C*`, `H-E1` | `stores/analysis.ts`, `stores/image.ts` (`setFile`, `switchToFile`, `removeFile`), `views/home/analysis-runner.svelte.ts`, `views/home/file-ingestion.svelte.ts` (`processBatch`, `ingestSelection`), `views/HomeView.svelte` (analysis `$effect`, remount seed), `views/ExportsView.svelte`, `views/exports/colors-export-runner.svelte.ts` (`ensureColorAnalysis`, `performSave`), `compute/bridge.ts`, `bridges/compute.ts`, `services/active-image.ts` |
| `ValuesAnalysis.*`, `H-V*`, `F-V*` | `stores/value-analysis.ts`, `stores/image.ts` (`removeFile`), `views/values/value-analysis-runner.svelte.ts`, `views/values/video-scrubber.svelte.ts`, `views/ValuesView.svelte` |
| `ValuesVideo.*`, `H-S*`, `F-S*` | `views/ValuesView.svelte`, `views/values/video-scrubber.svelte.ts`, `views/values/VideoScrubber.svelte`, `views/values/file-ingestion-values.svelte.ts`, `stores/image.ts` (`switchToFile`, `switchToVideo`) |
| `BatchAnalysis.*`, `H-B*`, `F-B*` | `stores/multi-analysis.ts`, `views/batch/batch-runner.svelte.ts`, `views/batch/batch-drop.svelte.ts`, `views/BatchView.svelte` |
| `VideoDecode.*`, `H-D*`, `F-D*` | `views/home/video-controller.svelte.ts` |
| `VideoStrip.*`, `H-T*`, `F-T*` | `views/home/video-controller.svelte.ts` (`scheduleVideoStripGeneration`, `regenerateStrip`, `probeVideoDuration`, `loadVideoSelection`), `views/home/VideoPanel.svelte`, `stores/video.ts` |
| `H-K*`, `F-K*` (no model) | `views/home/video-controller.svelte.ts` (`handleVideoMetadata`, `handleVideoSeeked`, `stepVideoFrames`, `resetVideoState`), `views/home/VideoPanel.svelte:61-63` |
| `Library.*`, `H-L*`, `F-L*` | `stores/image.ts`, `stores/video.ts`, `services/view-subscriptions.ts`, `components/MediaBucket.svelte`, `App.svelte`; `H-L4` also `components/study/FeedbackState.svelte` |
| `PasteIngest.*`, `H-A*`, `F-A*` | `App.svelte` (`pasteImageBlob`, `handlePaste`, `globalChooseMedia`), `services/media-ingestion.ts`, `components/MediaBucket.svelte` |
| `Prefs.*`, `H-P*`, `F-P*` | `stores/preferences.ts`, `stores/prefs.ts` |
| `H-W1` | `compute/worker-client.ts` |
| `H-N*`, `F-N1` (native) | `src-tauri/src/ffmpeg.rs` (`prune_sibling_pngs`) |

`verify` prints which of these files changed since `syncCommit`. A changed file means the model needs another look, even if the gate passes.

```json coverage
{
  "syncCommit": "b4046ffa5ac1ab3348147ec8338b16077e432e39",
  "files": [
    "tauri-app/src/lib/stores/analysis.ts",
    "tauri-app/src/lib/stores/image.ts",
    "tauri-app/src/lib/stores/value-analysis.ts",
    "tauri-app/src/lib/stores/multi-analysis.ts",
    "tauri-app/src/lib/stores/video.ts",
    "tauri-app/src/lib/stores/preferences.ts",
    "tauri-app/src/lib/stores/prefs.ts",
    "tauri-app/src/lib/views/HomeView.svelte",
    "tauri-app/src/lib/views/ValuesView.svelte",
    "tauri-app/src/lib/views/BatchView.svelte",
    "tauri-app/src/lib/views/ExportsView.svelte",
    "tauri-app/src/lib/views/home/analysis-runner.svelte.ts",
    "tauri-app/src/lib/views/home/file-ingestion.svelte.ts",
    "tauri-app/src/lib/views/home/video-controller.svelte.ts",
    "tauri-app/src/lib/views/values/value-analysis-runner.svelte.ts",
    "tauri-app/src/lib/views/values/video-scrubber.svelte.ts",
    "tauri-app/src/lib/views/batch/batch-runner.svelte.ts",
    "tauri-app/src/lib/views/batch/batch-drop.svelte.ts",
    "tauri-app/src/lib/views/exports/colors-export-runner.svelte.ts",
    "tauri-app/src/lib/services/view-subscriptions.ts",
    "tauri-app/src/lib/compute/bridge.ts",
    "tauri-app/src/lib/bridges/compute.ts",
    "tauri-app/src/lib/services/active-image.ts",
    "tauri-app/src/lib/services/media-ingestion.ts",
    "tauri-app/src/lib/views/values/file-ingestion-values.svelte.ts",
    "tauri-app/src/lib/compute/worker-client.ts",
    "tauri-app/src/lib/components/MediaBucket.svelte",
    "tauri-app/src/lib/components/study/FeedbackState.svelte",
    "tauri-app/src/lib/views/home/VideoPanel.svelte",
    "tauri-app/src/lib/views/values/VideoScrubber.svelte",
    "tauri-app/src/App.svelte",
    "tauri-app/src-tauri/src/ffmpeg.rs"
  ]
}
```
