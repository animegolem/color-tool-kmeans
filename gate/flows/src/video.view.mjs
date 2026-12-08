const words = {
  NoVideo: 'No video',
  Probing: 'Reading the video',
  Unreadable: 'Video unreadable',
  Decoding: 'Decoding a frame',
  Analyzing: 'Frame shown, analyzing',
  Analyzed: 'Frame and palette shown',
  RestoreDecoding: 'Restoring the earlier frame',
  WrongPalette: 'New frame, palette from another frame',
  DecodingOld: 'Reading the next video, old decode running',
  ControlsStuck: 'Frame controls disabled',
};
export const title = 'Video: load, probe, frame, scrub, return';
export const state = (v) => words[v.screen];
export const step = (a) =>
  ({
    YouOpenAVideo: 'you open a video',
    ProbeSucceeds: 'the video is readable',
    ProbeFails: 'the video cannot be read',
    DecodeFinishes: 'the frame is ready',
    AnalysisFinishes: 'the palette is ready',
    YouScrub: 'you scrub',
    YouLeaveVideo: 'you leave the video',
    YouReturnToIt: 'you return to a video seen before',
    YouScrubDuringRestore: 'you scrub within 250 ms (F-D2)',
    YouScrubAgain: 'you scrub',
    YouOpenAnotherDuringDecode: 'you open another video mid-decode',
    SecondProbeFails: 'the new video cannot be read (F-D1)',
    SecondProbeSucceeds: 'the video is readable',
    YouLeaveStuck: 'you leave the video',
  })[a];
