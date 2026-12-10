# Color Tool: minimal semantic model

Recovered from the source at commit `b4046ff`. Paths are relative to `tauri-app/src/` unless they start with `src-tauri/`.
Every finding with an ID was reproduced against the real code by the gate in this folder: TypeScript and Svelte under `happy-dom` with native calls mocked, or the real Rust function in a unit test (F-N1). None has yet been seen in the running app. Section 4.4 comes from reading the code.

**Second reader.** Genga (Review Lead, 2026-11-09) read F-C1, F-V1, the F-L2 click path and the frame prune against the code, replayed F-C1, F-V1, F-C2 and F-L2, and second-read the F-L2 delta. Every other finding, every spec, and everything added after the first letter (F-S*, F-N1, F-A*, F-T*, F-K*, the new F-L4 replay) has one author only. Say so wherever this is cited.

## 1. State: every value that changes what the user sees

**Library and selection**

| Value | Owner | Reaches the screen as |
| --- | --- | --- |
| `images[]` | `lib/stores/image.ts:49` | Bucket thumbnails and their order |
| `activeImageId` | `image.ts:50` | Active highlight; selects everything below |
| `imageDatasets` | `image.ts:52` | Native mode: a presence flag only (always an empty dataset) |
| `selectedFile` | `image.ts:64` (derived) | The image every view shows |
| `pendingVideoSwitch` + `_videoSwitchTimer` | `image.ts:346-358` | Which video opens next |
| `pinnedImageIds` | `lib/stores/multi-analysis.ts:6` | Pin marks, pin count, Batch grid |
| `__ACTIVE_IMAGE_PATH__` | `lib/services/active-image.ts` | Nothing directly; decides what Exports analyzes |

**Colors analysis**

| Value | Owner | Reaches the screen as |
| --- | --- | --- |
| `params` | `lib/stores/analysis.ts:20` | Controls. Five fields change the analysis (`clusters`, `quality`, `ignoreTopN`, `mergeThreshold`, `snapToReal`); the rest only change drawing |
| `analysisState`, `analysisError` | `analysis.ts:57,59` | Spinner, error card, Retry |
| `analysisById` | `analysis.ts:58` | Charts and exports. Keyed by image only, with no record of its parameters |
| `pendingAnalysisRequestToken` | `analysis.ts:62` | Who may finish the spinner |
| `lastRequestKey`, debounce, token, `spinnerVisible` | `views/home/analysis-runner.svelte.ts:28-38` | When analysis starts; spinner |
| `analysisIntentKey`, `displayResult`, `isScrubbing` | `views/HomeView.svelte:121,119,81` | Which result is drawn while the next one loads |

**Values analysis**

| Value | Owner | Reaches the screen as |
| --- | --- | --- |
| `valueAnalysisLevels` | `stores/value-analysis.ts:27` | Level control |
| `valueAnalysisByKey`, `StateByKey`, `ErrorByKey` | `value-analysis.ts:42-50` | Studies, spinner, error, per `image:levels:mode` |
| `pendingValueAnalysisTokenByKey` | `value-analysis.ts:53` | Who may finish each key |
| `analysis`, `displayAnalysis`, `displayImageId`, `levels` | `views/values/value-analysis-runner.svelte.ts:25-30` | Current or held study |
| `currentTime`, `extracting`, `decodeToken`, `frameId` | `views/values/video-scrubber.svelte.ts:27-37` | Scrubber position and busy state |

**Batch**

| Value | Owner | Reaches the screen as |
| --- | --- | --- |
| `batchParams` | `stores/batch-params.ts` | Controls |
| `multiAnalysisState`, `Result`, `Error`, `CompositePath` | `multi-analysis.ts:39-42` | Which page shows, results, grid |
| token, debounce, `lastRequestKey` | `views/batch/batch-runner.svelte.ts:42-46` | When re-analysis runs |
| `prevPinSnapshot`, `bodyReady`, `expandedPinId` | `views/BatchView.svelte:154,138,265` | Reset on pin change, first paint, overlay |

**Video on Colors**

| Value | Owner | Reaches the screen as |
| --- | --- | --- |
| `videoState` | `stores/video.ts:13` | Shared record of the open video |
| `videoStateCache` | `video.ts:29` | Position, length, frame and strip restored on return. Written by Colors and Values; outlives removal (F-L4) |
| 24 fields, chiefly `videoSelection`, `videoCurrentTime`, `videoFrameId`, `videoDecodeToken`, `frameDecoding`, `videoStripPath`, `_restoringFromSessionCache`, `_pendingSeekTime` | `views/home/video-controller.svelte.ts:57-81` | Panel, controls, strip, overlay |
| The `<video>` element's own `currentTime`, `duration`, `readyState` | browser | The moving picture |

**Exports, preferences, shell, disk**

| Value | Owner | Reaches the screen as |
| --- | --- | --- |
| `exportScale`, `exportDir`, `exportChecks`, `graphExportFormat`, `clusterMax`, `excludeTopMax`, `showSimplifiedTones`, `videoStripMode`, `videoFrameLabel` | `stores/exports.ts` | Settings and export output |
| `analysisRunning`, `isSaving`, `message` | `views/exports/colors-export-runner.svelte.ts:56-60` | Button states, status line |
| `current`, `queue`, disk record | `stores/prefs.ts:29-30` | Settings after a reload |
| `hydratingPreferences`, `preferencePersistenceWarning` | `stores/preferences.ts:31,28` | Warning strip |
| `currentView`, `libraryDrawerOpen`, `navCollapsed`, `narrowMode`, `compactSidebars`, `zoomOverlay` | `stores/navigation.ts`, `zoom.ts` | Layout, routing, zoom |
| `runtimeTarget` | `runtime/target.ts` | Which surfaces exist |
| A paste in flight (no variable: the `pasteImageBlob` closure) | `App.svelte:240-264` | The image that takes the screen when its save ends (F-A1) |
| `video-frame-*.png` (keep 80), `video-strip-*.png` (keep 10), value cache (v6), `snapshots/`, `settings.json` | `src-tauri/src` | Everything shown by asset URL |

## 2. Transitions

**Idempotent.** Calling twice equals calling once.
`resetAnalysis`, `clearActiveSelection`, `clearFile`, `clearPins`, `setActivePath`, `updateEntryPreview`, `cancelPending` (on what is visible), `switchToFile(sameId)`. A store completion is single-use: its token is spent. `scheduleAnalysisWith(sameKey)` is idempotent by design, and that design is the root of F-C1.

**Not idempotent.** `togglePin` is an involution, which matters in F-B5. `setFile(sameEntry)` drops that image's value studies again. `updateLevels` always re-requests.

**Commute.**
- Value store writes for different keys.
- `togglePin(a)` and `togglePin(b)`, on the pin set.
- Drawing-only parameters against any analysis; they only recompute the chart.
- `persistStore` saves to different sections, because the queue merges each patch on the latest `current`.
- Completions of different requests, once tokens decide ownership.

**Do not commute: order decides the screen.**

| Pair | Why order matters | Finding |
| --- | --- | --- |
| `scheduleAnalysisWith` then `cancelPending` | the key survives the cancel, so the next identical request is skipped | F-C1 |
| `switchToVideo` then `switchToFile` | the 150 ms timer survives the click | F-L1 |
| `togglePin` then in-flight completion | the run is not told about the pin change | F-B1 |
| `params` change then unmount | the seed marks unapplied work as done | F-C2, F-B4 |
| Exports completion then Home completion | the older unowned write takes the slot | F-C3 |
| `Reset` then a pending save | the save lands after the reset | F-P1 |
| `removeFile` then value completion | the token survives removal | F-V2 |
| restore decode then scrub | the flag is consumed by the wrong decode | F-D2 |
| frame step then `loadedmetadata` | the saved restore position overrides the step | F-K1 |
| paste then bucket click (or a second paste) | the save's continuation activates without checking | F-A1 |
| probe or strip for a video, then a switch away | the answer is dropped as stale, and a cache restore never asks again | F-T1, F-T4 |
| strip mode change, then return to a cached video | only the video on screen regenerates | F-T3 |
| drag on the Values scrubber, then a frame lands | the landing frame resets the handle | F-S1 |
| `videoState` subscribe then `videoStripMode` subscribe (`HomeView.svelte:384-391`) | the second regenerates what the first restored (deliberate, AUD-009) | none |
| Frame `setFile` then its analysis | `analysisState` reads `ready` for the previous frame until the new run ends | by design |

## 3. Dependencies: what must be true before each effect fires

| Effect | Must be true | Enforced by | Gap |
| --- | --- | --- | --- |
| Colors analysis starts | Image selected, status not error, no slider held, quiet period over, key not done | `HomeView.svelte:498-529`, debounce | "Key done" is claimed before the work runs (F-C1) |
| Colors result lands | Request still newest and still owns the slot | two token checks | Exports skips both (F-C3) |
| Cached result is shown | It was computed with the parameters on screen | nothing | F-C2 |
| Exports analyzes | The file being analyzed is the file selected | the global active path, set by each caller | F-C4 |
| Values analysis starts | Image selected, not pending, no result, real path | `ValuesView.svelte:208-221` | Error is not excluded (F-V1) |
| Values result lands | Newest, owns its key, image still exists | two token checks | Existence unchecked (F-V2) |
| Batch run starts | ≥2 pinned paths, none running, no result | button state | Pins remain changeable (F-B1) |
| Batch result lands | Newest, pins unchanged | token only | Pin change does not advance the token |
| Batch re-analysis | Status `ready`, result, ≥2 pins | `BatchView.svelte:170-177` | `idle` or `error` with a result strands the page (F-B2, F-B3) |
| Frame decode publishes | Same video, newest token | two checks plus a per-frame queue | Holds |
| Strip publishes | Same strip id, same video | `isStale` at `video-controller.svelte.ts:246-247` | Not same mode (F-T3) |
| A video on screen knows its length | Probe answered for it | Probe on a new load only | A cache restore never probes (F-T4) |
| A pending restore seek applies | It belongs to the video on screen, and no user seek came since | Nothing | F-K1, F-K2 |
| A paste takes the screen | It is still the user's latest choice | Nothing | F-A1 |
| A frame is pruned | No entry still points to it | Nothing: a count per prefix | F-N1 |
| Analysis skipped on restore | The cached palette is for this frame | Nothing: only that a palette exists | F-D2, F-D3 |
| Frame controls enabled | No decode is coming | `frameDecoding` | Never cleared by a reset (F-D1) |
| Video switch opens | User still wants it, and a page can take it | Debounce only | F-L1, F-L2 |
| Save reaches disk | Newest intent | Serial queue | Reset does not cancel debounces (F-P1) |
| A view uses module state | Only one view is mounted | `{#if}` routing, `App.svelte:395-412` | Holds, by construction |
| Native IPC stops when superseded | Rust can cancel | Nothing; abort only changes the check after the await | See section 4.4 |

## 4. Findings

Severity: **high** means wrong results shown as right, a normal flow broken, or an unbounded loop. Each has a replay in `harness/`; IDs match `baseline.json`.

### 4.1 Nondeterminism in awaits, retries and event order

| ID | Sev | In plain words |
| --- | --- | --- |
| F-C1 | high | Adding two or more files on Colors leaves the first image with no analysis until a setting changes. |
| F-V1 | high | A failing Values analysis restarts itself forever, with no pause and no user action. |
| F-C5 | high | The same retry loop, in Exports. |
| F-B1 | high | Pinning during a Batch run lands the old pin set as a Ready result. |
| F-D2 | high | Scrubbing within 250 ms of returning to a video shows the new frame with the old palette. |
| F-D3 | medium | Leaving a video mid-scrub restores the later frame with the earlier palette. |
| F-L1 | medium | Clicking a video and then a still within 150 ms opens the video. |
| F-L2 | medium | A video clicked on Settings waits unseen and opens later on another page. After the declared delta lands, such a click is dropped instead: on Settings or Batch it does nothing and says nothing. That is intended for now (Genga), not a new bug. |
| F-P1 | medium | Reset can be undone on disk by an edit made just before it. |
| F-S1 | medium | Dragging the Values scrubber while a frame lands pulls the handle back. |
| F-S4 | medium | On Values, a still clicked while a video is opening loses to the video. |
| F-S5 | medium | Leaving Values while a video is opening still opens it. |
| F-T1 | medium | Leave a video while its strip builds, come back after it finished: no strip, and none on the way. |
| F-T4 | medium | Leave a video before its length is known, come back: it never learns it (replayed), so the scrubber stays disabled (read). |
| F-A1 | low | A paste takes the screen when its save ends, over a later paste or a still clicked meanwhile. |
| F-K1 | low | A frame step before the `<video>` element loads is undone by the saved position; the palette is for the step. |
| F-K2 | low | Switch away from a restored video before it loads: the next video opens at the first one's saved time. |

**Timers in play:** Colors and Batch quiet period 400 ms, spinner delay 150 ms, frame decode 250 ms, video switch 150 ms, `el.load()` 100 ms, preference saves 500 ms. They are independent and only partly cancel one another.

**Effects versus awaits.** Svelte flushes `$effect`s in a microtask. A store write and its effect are therefore atomic with respect to timers and IPC, but not with respect to the next `await` continuation in the same turn. That is what makes F-C1 and F-B1 deterministic rather than rare.

**Retries** are inconsistent: Colors retries on the user's click, Values and Exports without limit, Batch never, and the preference queue never. A failed strip is never retried (F-T2), and Values and Exports have no retry control, so stopping their loops needs one (Genga's sizing note).

**F-K1 and F-K2 fix an event order by hand.** The element is a stand-in and the test calls `handleVideoMetadata` and `handleVideoSeeked` itself. They show what the real handlers do in that order, not that WebKit produces it. F-K1 lost the step in 3 of 6 orders: every one where the metadata arrives after the step.

**Seeded k-means.** Every Colors, Exports and Batch request passes `seed: 1`, so reruns are not a source of drift in the renderer. The Rust side is outside this model.

### 4.2 Invariants enforced by hope

| ID | Sev | Assumed | Reality |
| --- | --- | --- | --- |
| F-C2, F-B4 | high | A cached result matches the controls | Results carry no parameters, and remount seeds from today's controls |
| F-C3 | medium | Every writer holds a token | `requestToken?` is optional, and Exports omits it |
| F-C4 | medium | The global path equals the selected file | Ten call sites maintain it by hand |
| F-B2 | medium | The results page always has a live run state | Cancel can leave `idle` with a result |
| F-B3 | medium | Errors have a place to appear | The only render site is on the other branch |
| F-B5, F-B6 | medium | A caller sees the id `setFile`/`appendFile` settled on | `setFile` mutates its argument; `appendFile` returns silently |
| F-L3 | medium | Every "add" clears the open video | App and Values do; Batch does not, so the video stays active alongside the new still |
| F-D1 | low | `frameDecoding` means a decode is coming | A reset can orphan it |
| F-N1 | medium | A pruned frame is no longer needed | `prune_sibling_pngs("video-frame-", 80)` (`src-tauri/src/ffmpeg.rs:262-296`) counts every video's frames and thumbnails together. The Rust test writes a frame for video A, then 80 for B: A's goes. F-V3 makes that reachable by ordinary scrubbing. That the bucket then shows a broken thumbnail is inferred from the callers, not replayed |
| F-S2, F-T2, F-A2 | medium, low, low | A failure the user caused is shown to them | A failed Values extraction, a failed or refused strip, and a failed paste are logged only |
| F-S3 | medium | Values shows the frame at its position | Returning after Colors moved the position shows an older frame; it re-extracts only when the video changed |
| F-L4 | low | The video cache follows the library | Removal leaves the row. A video removed and added again reopens at its old position and frame, with no probe. Kept open on Genga's test |

**The Colors crash on held IMP-208.** Not a finding against `main`, which has no `FeedbackState` on Colors; recorded so it is not lost. Svelte 5.39.6 re-runs block effects marked by a write made inside an effect in `reactions` order, not tree order (`reactivity/batch.js`, the `eager_block_effects` loop). A child block created during its parent's first run registers first, so `FeedbackState`'s `{#if state.requestProvenance}` runs on a null prop before the parent `{:else if feedbackState}` can remove it. Three routes on 208: F-L2's parked click (route D), leaving Colors during a video's first decode and returning (E), and arriving on Colors with a video set and no frame yet (F); F-S5 is a fourth way into F (reasoned, not replayed on 208). Fixed in Svelte 5.41.2 (5.41.1 crashes, 5.41.2 does not). The declared delta guards the read site with `state?.` until the lock moves; `H-L4` is the check, and can only fail on a tree with 208.

### 4.3 One fact stored in two places, drifting

| Fact | Copies | Consequence |
| --- | --- | --- |
| The file to analyze | `activeImageId`→`images[].path`; `__ACTIVE_IMAGE_PATH__` | F-C4 |
| "Already analyzed" | `analysisIntentKey`; `lastRequestKey`; `analysisById` | F-C1, F-C2 |
| The key's fields | `HomeView.svelte:127-134`; `analysis-runner.svelte.ts:115-127`; `:224-235` | Three copies to keep equal |
| Analysis constants | `analysis-runner` ×3; `colors-export-runner:107-110`; `batch-runner:17-20` | A change must land five times |
| Video position | element; `videoCurrentTime`; `videoState`; `videoStateCache`; `frameTimestamp`; scrubber `currentTime` | F-D3 |
| Video identity | `videoSelection.path`; `videoState.path`; scrubber `videoPath`; `ImageEntry.videoPath` | Sync by subscription order |
| Duration | `probeVideoDuration`; `handleVideoMetadata` | Last writer wins |
| "Is this a video" | `isVideoFile`; `inferMimeType`; `/\.mp4$/` at `ValuesView.svelte:215`; `entry.videoPath` | `.mov`/`.webm` take a different path on Values |
| Invalidate an image | `invalidateValueAnalysisForImage`; `invalidateAnalysisForImage`; `removeFile` | Only the first voids tokens (F-V2) |
| Video cache lifetime | `videoStateCache`; `images[]` | F-L4 |
| Video length | controller `videoDuration`; the cached copy; `videoState.duration`; the element's `duration` | A cached zero is trusted (F-T4) |
| Strip mode | `videoStripMode` store; the mode each cached strip was built in (not recorded) | F-T3 |
| Pending restore position | `_pendingSeekTime`, never cleared by a reset | F-K2 |
| Levels | `valueAnalysisLevels`; runner `levels`; the `notanMode` argument | Agreeing today, three writers |
| Scroll lock | Three identical copies across the runners | Copy maintenance |

### 4.4 Work that never reaches the screen

| Work | Where | Note |
| --- | --- | --- |
| Superseded native k-means runs to the end | `bridges/compute.ts:346`, no cancel in `src-tauri` | Abort only drops the answer |
| Superseded FFmpeg frames and strips | `bridges/video.ts` | Same |
| Every retry of F-V1 and F-C5 | | Unbounded |
| Strip regenerated on every Colors entry | `HomeView.svelte:391` | Deliberate (AUD-009); up to 30,000 frames each time |
| Thumbnail FFmpeg for a duplicate that is then rejected | `services/media-ingestion.ts:53-66` runs before dedup | Wasted, leaves a frame file |
| A new frame file per Values scrub | F-V3 | Only the last is ever cleaned |
| A strip built while its video was off screen | F-T1 | Written to disk, dropped as stale, never reused |
| A probe answered while its video was off screen | F-T4 | Dropped; the cache keeps zero |
| Value study re-requested when cached | `value-analysis-runner.svelte.ts:171` | Cheap, disk-cached |
| `lastMaskKey` and its effect | `value-analysis-runner.svelte.ts:31,174-185`, `ValuesView.svelte:223` | Written, never read |
| `devlog` to IPC in production | `main.ts`, `utils/devlog.ts:42-45` | One IPC per log line, no DEV guard |
| Browser `loadImageDataset` | `views/home/file-ingestion.svelte.ts:124` | Decoded pixels unused except as a validity check |
| Orphan write after removal | F-V2 | Stored, never read |
| Renderer and native heartbeats | `App.svelte`, `src-tauri/src/main.rs:66-72` | Logs only |

### 4.5 The carve (Genga's rulings, 2026-11-09)

Seven root causes. Minting waits on IMP-208 landing and Golem's live look at F-C1 and F-V1 (and F-T4, if he's willing).

| Root cause | Findings |
| --- | --- |
| An error stops retries until the user acts, with a user retry control and a place on screen for failures | F-V1, F-C5; F-S2, F-T2, F-A2 |
| Cancelling clears "already analyzed" | F-C1 |
| Results record the settings and frame that made them; a landing frame checks it is still the one asked for | F-C2, F-B4, F-D2, F-D3, F-S1 |
| One owner for analysis writes; retire the global active path | F-C3, F-C4 |
| A Batch run is tied to its pins | F-B1, F-B2, F-B3, F-B5, F-B6 |
| One "select media" command; the user's latest choice wins; leaving cancels a pending open | F-L1, F-L2, F-L3, F-A1, F-S4, F-S5 |
| A session-cache restore re-asks what it doesn't know, and never overwrites a newer user step | F-T1, F-T3, F-T4, F-L4, F-S3, F-K1; F-K2 beside it |

Small ones: F-P1, F-V2, F-D1. F-V3 and F-N1 are one harm, rated medium, filed under the native item. F-T4 is medium until the disabled scrubber is seen, then high. F-S5 is also a route into the 208 crash, so the Svelte ticket's checks include it.

## 5. Machines and how the gate covers them

| Machine | Model | Real-code replay |
| --- | --- | --- |
| Colors analysis | `specs/ColorsAnalysis.tla` | Real `HomeView`, `ExportsView`, runner, store |
| Values analysis | `specs/ValuesAnalysis.tla` | Real `ValuesView`, runner, store |
| Batch | `specs/BatchAnalysis.tla` | Real `BatchView`, runner, store |
| Colors video decode | `specs/VideoDecode.tla` | Real controller |
| Colors timeline strip | `specs/VideoStrip.tla` | Real controller |
| `<video>` element position | none | Real controller, a stand-in element, every order of step, metadata and decode |
| Library and video switch | `specs/Library.tla` | Real stores, `HomeView`, `BatchView`, controller (F-L4) |
| Values video and scrubber | `specs/ValuesVideo.tla` | Real `ValuesView` and scrubber |
| Paste and global add media | `specs/PasteIngest.tla` | Real `App` |
| Preference persistence | `specs/Prefs.tla` | Real queue and subscriptions |
| Native frame prune | none | The real `prune_sibling_pngs`, cut from `ffmpeg.rs` at run time, in a Rust unit test |
| Browser worker client | none | Real client, every event order |
| Export save lock | none | Real runner |

Not covered: drag-depth and layout state (EPIC-027 replaces that shell), the zoom overlay, real `<video>` media in WebKit, FFmpeg itself, the value cache, and artifact ownership on disk beyond the frame prune.
