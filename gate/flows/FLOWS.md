# Major user flows

Each chart comes from a small TLA+ flow in `src/`, checked and drawn by `/statechart`. Red states break a rule; the finding IDs on the arrows are the replays in `../harness/`. These flows are a reader's summary of the gate, not part of it: `../specs/` is what the gate checks. No step is hidden. Where two actions make the same move they share one arrow, which is why Library has 16 arrows for 18 steps and Values has 11 for 12.

Rebuild one with `/statechart` on `src/<Name>Flow.tla`, its `.cfg`, and `src/<name>.view.mjs`, into a new output folder.

## Colors: add a still, analyze, tweak, export

```mermaid
---
title: "Colors: add a still, analyze, tweak, export"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: wrong
    lg1: busy
    lg2: ok
    lg3: Breaks EveryAddedImageGetsAnalyzed or PaletteMatchesControls
    lg4: Path to the EveryAddedImageGetsAnalyzed or PaletteMatchesControls bug
  }
  class lg0 orange
  class lg1 blue
  class lg2 teal
  class lg3 breaks
  class lg4 bugPath
  s0: No image
  s1: Image shown, never analyzed
  s2: Waiting to analyze
  s3: Analyzing
  s4: Analysis failed, Retry offered
  s5: Palette shown
  s6: Exporting the current palette
  s7: Old palette shown, new settings waiting
  s8: Old palette under new settings
  s9: Exporting the old palette
  [*] --> s0
  s0 --> s1: you add several files (F-C1)
  s0 --> s2: you add one image
  s1 --> s0: you remove the image
  s1 --> s2: you move a slider
  s2 --> s3: the 400 ms quiet period ends
  s3 --> s4: the analysis fails
  s3 --> s5: the analysis finishes
  s4 --> s0: you remove the image
  s4 --> s2: you press Retry
  s5 --> s0: you remove the image
  s5 --> s6: you open Exports
  s5 --> s7: you move a slider
  s6 --> s5: you finish exporting
  s7 --> s3: the 400 ms quiet period ends
  s7 --> s8: you switch page within 400 ms (F-C2)
  s8 --> s0: you remove the image
  s8 --> s7: you move a slider
  s8 --> s9: you export
  s9 --> s8: you finish exporting
  classDef breaks fill:#ffecee,stroke:#e72e3b,stroke-width:2.5px,color:#cd2834
  class s0 teal
  class s0 bugPath
  class s1 orange
  class s1 breaks
  class s1 bugPath
  class s2 blue
  class s2 bugPath
  class s3 blue
  class s3 bugPath
  class s4 teal
  class s5 teal
  class s5 bugPath
  class s6 teal
  class s7 blue
  class s7 bugPath
  class s8 orange
  class s8 breaks
  class s8 bugPath
  class s9 orange
  class s9 breaks
```

TLC reached 10 states and 19 steps. The chart draws 10 states and 19 arrows.

### EveryAddedImageGetsAnalyzed breaks
The shortest path has 1 step:
0. No image
1. you add several files (F-C1): Image shown, never analyzed

### PaletteMatchesControls breaks
The shortest path has 5 steps:
0. No image
1. you add one image: Waiting to analyze
2. the 400 ms quiet period ends: Analyzing
3. the analysis finishes: Palette shown
4. you move a slider: Old palette shown, new settings waiting
5. you switch page within 400 ms (F-C2): Old palette under new settings

### Rules that hold
NoDeadlock

## Video: load, probe, frame, scrub, return

```mermaid
---
title: "Video: load, probe, frame, scrub, return"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: Breaks ControlsNeverStick or PaletteMatchesFrame
    lg1: Path to the ControlsNeverStick or PaletteMatchesFrame bug
  }
  class lg0 breaks
  class lg1 bugPath
  s0: No video
  s1: Reading the video
  s2: Restoring the earlier frame
  s3: Frame and palette shown
  s4: Decoding a frame
  s5: Video unreadable
  s6: New frame, palette from another frame
  s7: Frame shown, analyzing
  s8: Reading the next video, old decode running
  s9: Frame controls disabled
  [*] --> s0
  s0 --> s1: you open a video
  s0 --> s2: you return to a video seen before
  s1 --> s4: the video is readable
  s1 --> s5: the video cannot be read
  s2 --> s3: the frame is ready
  s2 --> s6: you scrub within 250 ms (F-D2)
  s3 --> s0: you leave the video
  s3 --> s4: you scrub
  s4 --> s7: the frame is ready
  s4 --> s8: you open another video mid-decode
  s5 --> s0: you leave the video
  s6 --> s0: you leave the video
  s6 --> s4: you scrub
  s7 --> s3: the palette is ready
  s8 --> s4: the video is readable
  s8 --> s9: the new video cannot be read (F-D1)
  s9 --> s0: you leave the video
  classDef breaks fill:#ffecee,stroke:#e72e3b,stroke-width:2.5px,color:#cd2834
  class s0 bugPath
  class s1 bugPath
  class s2 bugPath
  class s4 bugPath
  class s6 breaks
  class s6 bugPath
  class s8 bugPath
  class s9 breaks
  class s9 bugPath
```

TLC reached 10 states and 17 steps. The chart draws 10 states and 17 arrows.

### PaletteMatchesFrame breaks
The shortest path has 2 steps:
0. No video
1. you return to a video seen before: Restoring the earlier frame
2. you scrub within 250 ms (F-D2): New frame, palette from another frame

### ControlsNeverStick breaks
The shortest path has 4 steps:
0. No video
1. you open a video: Reading the video
2. the video is readable: Decoding a frame
3. you open another video mid-decode: Reading the next video, old decode running
4. the new video cannot be read (F-D1): Frame controls disabled

### Rules that hold
NoDeadlock

## Values: levels, frames, failure, removal

```mermaid
---
title: "Values: levels, frames, failure, removal"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: Breaks NoResultOutlivesItsImage or OnlyYouCanRetry
    lg1: Path to the NoResultOutlivesItsImage or OnlyYouCanRetry bug
  }
  class lg0 breaks
  class lg1 bugPath
  s0: No media
  s1: Generating value study
  s2: Value analysis failed
  s3: Image removed, result still coming
  s4: Value study shown
  s5: Retrying with no user action
  [*] --> s0
  s0 --> s1: you add media
  s1 --> s2: the analysis fails
  s1 --> s3: you remove the image (F-V2)
  s1 --> s4: the study is ready
  s2 --> s1: you change levels
  s2 --> s5: the page retries by itself, forever (F-V1)
  s3 --> s0: the result lands anyway
  s4 --> s0: you remove the image
  s4 --> s1: you change levels or you scrub to a frame
  s5 --> s2: the analysis fails
  s5 --> s4: the study is ready
  classDef breaks fill:#ffecee,stroke:#e72e3b,stroke-width:2.5px,color:#cd2834
  class s0 bugPath
  class s1 bugPath
  class s2 bugPath
  class s3 breaks
  class s3 bugPath
  class s5 breaks
  class s5 bugPath
```

TLC reached 6 states and 12 steps. The chart draws 6 states and 11 arrows.

### NoResultOutlivesItsImage breaks
The shortest path has 2 steps:
0. No media
1. you add media: Generating value study
2. you remove the image (F-V2): Image removed, result still coming

### OnlyYouCanRetry breaks
The shortest path has 3 steps:
0. No media
1. you add media: Generating value study
2. the analysis fails: Value analysis failed
3. the page retries by itself, forever (F-V1): Retrying with no user action

### Rules that hold
NoDeadlock

## Batch: pin, analyze, change, leave

```mermaid
---
title: "Batch: pin, analyze, change, leave"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: Breaks ErrorsAreVisible or ResultsDescribeTheCurrentPins or ResultsPageStaysLive
    lg1: Path to the ErrorsAreVisible or ResultsDescribeTheCurrentPins or ResultsPageStaysLive bug
  }
  class lg0 breaks
  class lg1 bugPath
  s0: Fewer than two pins
  s1: Pins chosen
  s2: Building the grid
  s3: Analyzing the grid
  s4: Failed, error shown
  s5: Still running for the old pins
  s6: Results shown
  s7: Results for other pins shown as current
  s8: Results shown, re-analyzing
  s9: Old results, error not shown
  s10: Results shown, controls do nothing
  [*] --> s0
  s0 --> s1: you pin two images
  s1 --> s0: you clear the pins
  s1 --> s2: you press Analyze
  s2 --> s3: the grid is ready
  s2 --> s4: the grid fails
  s2 --> s5: you change pins during the run (F-B1)
  s3 --> s4: the analysis fails
  s3 --> s5: you change pins during the run (F-B1)
  s3 --> s6: the analysis finishes
  s4 --> s1: you change the pins
  s5 --> s7: the old run finishes
  s6 --> s1: you change the pins
  s6 --> s8: you change a setting
  s7 --> s1: you change the pins
  s8 --> s6: the analysis finishes
  s8 --> s9: the re-analysis fails (F-B3)
  s8 --> s10: you leave during the re-analysis (F-B2)
  s9 --> s1: you change the pins
  s10 --> s1: you change the pins
  classDef breaks fill:#ffecee,stroke:#e72e3b,stroke-width:2.5px,color:#cd2834
  class s0 bugPath
  class s1 bugPath
  class s2 bugPath
  class s3 bugPath
  class s5 bugPath
  class s6 bugPath
  class s7 breaks
  class s7 bugPath
  class s8 bugPath
  class s9 breaks
  class s9 bugPath
  class s10 breaks
  class s10 bugPath
```

TLC reached 11 states and 19 steps. The chart draws 11 states and 19 arrows.

### ResultsDescribeTheCurrentPins breaks
The shortest path has 4 steps:
0. Fewer than two pins
1. you pin two images: Pins chosen
2. you press Analyze: Building the grid
3. you change pins during the run (F-B1): Still running for the old pins
4. the old run finishes: Results for other pins shown as current

### ErrorsAreVisible breaks
The shortest path has 6 steps:
0. Fewer than two pins
1. you pin two images: Pins chosen
2. you press Analyze: Building the grid
3. the grid is ready: Analyzing the grid
4. the analysis finishes: Results shown
5. you change a setting: Results shown, re-analyzing
6. the re-analysis fails (F-B3): Old results, error not shown

### ResultsPageStaysLive breaks
The shortest path has 6 steps:
0. Fewer than two pins
1. you pin two images: Pins chosen
2. you press Analyze: Building the grid
3. the grid is ready: Analyzing the grid
4. the analysis finishes: Results shown
5. you change a setting: Results shown, re-analyzing
6. you leave during the re-analysis (F-B2): Results shown, controls do nothing

### Rules that hold
NoDeadlock

## Library: select, switch page, remove, clear

```mermaid
---
title: "Library: select, switch page, remove, clear"
---
stateDiagram-v2
  state "Legend" as legend {
    lg0: Breaks LastClickWins or NoSurpriseVideoLoad
    lg1: Path to the LastClickWins or NoSurpriseVideoLoad bug
  }
  class lg0 breaks
  class lg1 bugPath
  s0: Nothing selected
  s1: Still selected
  s2: Video click parked with no page to take it
  s3: Video switch waiting 150 ms
  s4: Still clicked, video switch still waiting
  s5: Video open
  s6: Video opens on arrival, unasked
  s7: Video open though a still was clicked last
  [*] --> s0
  s0 --> s1: you click a still
  s0 --> s2: you click a video on Settings
  s0 --> s3: you click a video
  s1 --> s0: you press Clear All or you remove it
  s1 --> s2: you click a video on Settings
  s1 --> s3: you click a video
  s2 --> s6: you later open Colors or Values (F-L2)
  s3 --> s4: you click a still within 150 ms (F-L1)
  s3 --> s5: the 150 ms switch timer ends
  s4 --> s7: the 150 ms switch timer ends
  s5 --> s0: you press Clear All or you remove it
  s5 --> s1: you click a still
  s5 --> s3: you click a video
  s6 --> s5: the video finishes loading
  s7 --> s0: you press Clear All
  s7 --> s1: you click a still
  classDef breaks fill:#ffecee,stroke:#e72e3b,stroke-width:2.5px,color:#cd2834
  class s0 bugPath
  class s2 bugPath
  class s3 bugPath
  class s4 bugPath
  class s6 breaks
  class s6 bugPath
  class s7 breaks
  class s7 bugPath
```

TLC reached 8 states and 18 steps. The chart draws 8 states and 16 arrows.

### NoSurpriseVideoLoad breaks
The shortest path has 2 steps:
0. Nothing selected
1. you click a video on Settings: Video click parked with no page to take it
2. you later open Colors or Values (F-L2): Video opens on arrival, unasked

### LastClickWins breaks
The shortest path has 3 steps:
0. Nothing selected
1. you click a video: Video switch waiting 150 ms
2. you click a still within 150 ms (F-L1): Still clicked, video switch still waiting
3. the 150 ms switch timer ends: Video open though a still was clicked last

### Rules that hold
NoDeadlock
