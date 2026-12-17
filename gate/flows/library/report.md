# LibraryFlow

TLC reached 8 states and 18 steps. The chart draws 8 states and 16 arrows.

## NoSurpriseVideoLoad breaks
The shortest path has 2 steps:
0. Nothing selected
1. you click a video on Settings: Video click parked with no page to take it
2. you later open Colors or Values (F-L2): Video opens on arrival, unasked

## LastClickWins breaks
The shortest path has 3 steps:
0. Nothing selected
1. you click a video: Video switch waiting 150 ms
2. you click a still within 150 ms (F-L1): Still clicked, video switch still waiting
3. the 150 ms switch timer ends: Video open though a still was clicked last

## Rules that hold
NoDeadlock
