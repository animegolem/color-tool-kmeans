const words = {
  TooFewPins: 'Fewer than two pins',
  Selection: 'Pins chosen',
  Compositing: 'Building the grid',
  Analyzing: 'Analyzing the grid',
  Results: 'Results shown',
  Failed: 'Failed, error shown',
  Rerunning: 'Results shown, re-analyzing',
  ErrorHidden: 'Old results, error not shown',
  ResultsDead: 'Results shown, controls do nothing',
  RunForOldPins: 'Still running for the old pins',
  WrongPins: 'Results for other pins shown as current',
};
export const title = 'Batch: pin, analyze, change, leave';
export const state = (v) => words[v.screen];
export const step = (a) =>
  ({
    YouPinTwoImages: 'you pin two images',
    YouPressAnalyze: 'you press Analyze',
    GridReady: 'the grid is ready',
    GridFails: 'the grid fails',
    AnalysisFinishes: 'the analysis finishes',
    AnalysisFails: 'the analysis fails',
    RerunFails: 'the re-analysis fails (F-B3)',
    YouChangePins: 'you change the pins',
    YouChangePinsDuringRun: 'you change pins during the run (F-B1)',
    OldRunFinishes: 'the old run finishes',
    YouChangeSettings: 'you change a setting',
    YouLeaveDuringRerun: 'you leave during the re-analysis (F-B2)',
    YouClearPins: 'you clear the pins',
  })[a];
