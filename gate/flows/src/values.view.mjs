const words = {
  NoMedia: 'No media',
  Requesting: 'Generating value study',
  Showing: 'Value study shown',
  Failed: 'Value analysis failed',
  RetryingAlone: 'Retrying with no user action',
  Orphan: 'Image removed, result still coming',
};
export const title = 'Values: levels, frames, failure, removal';
export const state = (v) => words[v.screen];
export const step = (a) =>
  ({
    YouAddMedia: 'you add media',
    RequestFinishes: 'the study is ready',
    RequestFails: 'the analysis fails',
    TheViewRetriesByItself: 'the page retries by itself, forever (F-V1)',
    YouChangeLevels: 'you change levels',
    YouScrubAFrame: 'you scrub to a frame',
    YouRemoveWhileRequesting: 'you remove the image (F-V2)',
    LateResultArrives: 'the result lands anyway',
    YouRemoveTheMedia: 'you remove the image',
  })[a];
