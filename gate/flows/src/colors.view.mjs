const words = {
  Empty: 'No image',
  Waiting: 'Waiting to analyze',
  WaitingOldShown: 'Old palette shown, new settings waiting',
  Analyzing: 'Analyzing',
  Showing: 'Palette shown',
  Failed: 'Analysis failed, Retry offered',
  NoAnalysis: 'Image shown, never analyzed',
  StalePalette: 'Old palette under new settings',
  Exporting: 'Exporting the current palette',
  StaleExport: 'Exporting the old palette',
};
export const title = 'Colors: add a still, analyze, tweak, export';
export const state = (v) => words[v.screen];
export const step = (a) =>
  ({
    YouAddOneImage: 'you add one image',
    YouAddSeveralImages: 'you add several files (F-C1)',
    QuietPeriodEnds: 'the 400 ms quiet period ends',
    AnalysisFinishes: 'the analysis finishes',
    AnalysisFails: 'the analysis fails',
    YouPressRetry: 'you press Retry',
    YouMoveASlider: 'you move a slider',
    YouLeaveDuringQuietPeriod: 'you switch page within 400 ms (F-C2)',
    YouOpenExports: 'you open Exports',
    YouExportStale: 'you export',
    YouFinishExporting: 'you finish exporting',
    YouRemoveTheImage: 'you remove the image',
  })[a];
export const group = (v) =>
  ['NoAnalysis', 'StalePalette', 'StaleExport'].includes(v.screen)
    ? 'wrong'
    : ['Waiting', 'WaitingOldShown', 'Analyzing'].includes(v.screen)
      ? 'busy'
      : 'ok';
export const colors = { wrong: 'orange', busy: 'blue', ok: 'teal' };
