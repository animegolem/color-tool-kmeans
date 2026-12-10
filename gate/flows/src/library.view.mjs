const words = {
  NothingSelected: 'Nothing selected',
  Still: 'Still selected',
  Video: 'Video open',
  VideoWaiting: 'Video switch waiting 150 ms',
  StillClickedAfterVideo: 'Still clicked, video switch still waiting',
  VideoOverrodeClick: 'Video open though a still was clicked last',
  VideoParked: 'Video click parked with no page to take it',
  VideoSurprise: 'Video opens on arrival, unasked',
};
export const title = 'Library: select, switch page, remove, clear';
export const state = (v) => words[v.screen];
export const step = (a) =>
  ({
    YouClickAStill: 'you click a still',
    YouClickAVideo: 'you click a video',
    YouClickAVideoOnSettings: 'you click a video on Settings',
    SwitchTimerEnds: 'the 150 ms switch timer ends',
    YouClickStillWithin150ms: 'you click a still within 150 ms (F-L1)',
    YouClickAgain: 'you click a still',
    YouEnterColorsLater: 'you later open Colors or Values (F-L2)',
    YouNavigateOn: 'the video finishes loading',
    YouRemoveTheSelection: 'you remove it',
    YouClearAll: 'you press Clear All',
  })[a];
