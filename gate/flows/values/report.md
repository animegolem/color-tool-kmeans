# ValuesFlow

TLC reached 6 states and 12 steps. The chart draws 6 states and 11 arrows.

## NoResultOutlivesItsImage breaks
The shortest path has 2 steps:
0. No media
1. you add media: Generating value study
2. you remove the image (F-V2): Image removed, result still coming

## OnlyYouCanRetry breaks
The shortest path has 3 steps:
0. No media
1. you add media: Generating value study
2. the analysis fails: Value analysis failed
3. the page retries by itself, forever (F-V1): Retrying with no user action

## Rules that hold
NoDeadlock
