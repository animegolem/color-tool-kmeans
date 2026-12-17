# ColorsFlow

TLC reached 10 states and 19 steps. The chart draws 10 states and 19 arrows.

## EveryAddedImageGetsAnalyzed breaks
The shortest path has 1 step:
0. No image
1. you add several files (F-C1): Image shown, never analyzed

## PaletteMatchesControls breaks
The shortest path has 5 steps:
0. No image
1. you add one image: Waiting to analyze
2. the 400 ms quiet period ends: Analyzing
3. the analysis finishes: Palette shown
4. you move a slider: Old palette shown, new settings waiting
5. you switch page within 400 ms (F-C2): Old palette under new settings

## Rules that hold
NoDeadlock
