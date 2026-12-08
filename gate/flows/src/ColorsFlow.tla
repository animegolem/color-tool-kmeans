---- MODULE ColorsFlow ----
(* User flow: add a still, analyze, tweak, export. Each bad state is a finding the gate replays on the real code. *)
VARIABLE screen
Init == screen = "Empty"
YouAddOneImage == (screen = "Empty" /\ screen' = "Waiting")
YouAddSeveralImages == (screen = "Empty" /\ screen' = "NoAnalysis")
QuietPeriodEnds == (screen = "Waiting" /\ screen' = "Analyzing") \/ (screen = "WaitingOldShown" /\ screen' = "Analyzing")
AnalysisFinishes == (screen = "Analyzing" /\ screen' = "Showing")
AnalysisFails == (screen = "Analyzing" /\ screen' = "Failed")
YouPressRetry == (screen = "Failed" /\ screen' = "Waiting")
YouMoveASlider == (screen = "Showing" /\ screen' = "WaitingOldShown") \/ (screen = "NoAnalysis" /\ screen' = "Waiting") \/ (screen = "StalePalette" /\ screen' = "WaitingOldShown")
YouLeaveDuringQuietPeriod == (screen = "WaitingOldShown" /\ screen' = "StalePalette")
YouOpenExports == (screen = "Showing" /\ screen' = "Exporting")
YouExportStale == (screen = "StalePalette" /\ screen' = "StaleExport")
YouFinishExporting == (screen = "Exporting" /\ screen' = "Showing") \/ (screen = "StaleExport" /\ screen' = "StalePalette")
YouRemoveTheImage == (screen = "Showing" /\ screen' = "Empty") \/ (screen = "Failed" /\ screen' = "Empty") \/ (screen = "NoAnalysis" /\ screen' = "Empty") \/ (screen = "StalePalette" /\ screen' = "Empty")
Next == YouAddOneImage \/ YouAddSeveralImages \/ QuietPeriodEnds \/ AnalysisFinishes \/ AnalysisFails \/ YouPressRetry
  \/ YouMoveASlider \/ YouLeaveDuringQuietPeriod \/ YouOpenExports \/ YouExportStale \/ YouFinishExporting \/ YouRemoveTheImage
EveryAddedImageGetsAnalyzed == screen # "NoAnalysis"
PaletteMatchesControls == screen \notin {"StalePalette", "StaleExport"}
====
