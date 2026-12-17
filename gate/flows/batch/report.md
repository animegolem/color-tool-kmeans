# BatchFlow

TLC reached 11 states and 19 steps. The chart draws 11 states and 19 arrows.

## ResultsDescribeTheCurrentPins breaks
The shortest path has 4 steps:
0. Fewer than two pins
1. you pin two images: Pins chosen
2. you press Analyze: Building the grid
3. you change pins during the run (F-B1): Still running for the old pins
4. the old run finishes: Results for other pins shown as current

## ErrorsAreVisible breaks
The shortest path has 6 steps:
0. Fewer than two pins
1. you pin two images: Pins chosen
2. you press Analyze: Building the grid
3. the grid is ready: Analyzing the grid
4. the analysis finishes: Results shown
5. you change a setting: Results shown, re-analyzing
6. the re-analysis fails (F-B3): Old results, error not shown

## ResultsPageStaysLive breaks
The shortest path has 6 steps:
0. Fewer than two pins
1. you pin two images: Pins chosen
2. you press Analyze: Building the grid
3. the grid is ready: Analyzing the grid
4. the analysis finishes: Results shown
5. you change a setting: Results shown, re-analyzing
6. you leave during the re-analysis (F-B2): Results shown, controls do nothing

## Rules that hold
NoDeadlock
