# VideoFlow

TLC reached 10 states and 17 steps. The chart draws 10 states and 17 arrows.

## PaletteMatchesFrame breaks
The shortest path has 2 steps:
0. No video
1. you return to a video seen before: Restoring the earlier frame
2. you scrub within 250 ms (F-D2): New frame, palette from another frame

## ControlsNeverStick breaks
The shortest path has 4 steps:
0. No video
1. you open a video: Reading the video
2. the video is readable: Decoding a frame
3. you open another video mid-decode: Reading the next video, old decode running
4. the new video cannot be read (F-D1): Frame controls disabled

## Rules that hold
NoDeadlock
