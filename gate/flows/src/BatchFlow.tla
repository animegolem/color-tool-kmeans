---- MODULE BatchFlow ----
(* User flow: pin, analyze, change pins or settings, leave. *)
VARIABLE screen
Init == screen = "TooFewPins"
YouPinTwoImages == (screen = "TooFewPins" /\ screen' = "Selection")
YouPressAnalyze == (screen = "Selection" /\ screen' = "Compositing")
GridReady == (screen = "Compositing" /\ screen' = "Analyzing")
GridFails == (screen = "Compositing" /\ screen' = "Failed")
AnalysisFinishes == (screen = "Analyzing" /\ screen' = "Results") \/ (screen = "Rerunning" /\ screen' = "Results")
AnalysisFails == (screen = "Analyzing" /\ screen' = "Failed")
RerunFails == (screen = "Rerunning" /\ screen' = "ErrorHidden")
YouChangePins == (screen = "Results" /\ screen' = "Selection") \/ (screen = "Failed" /\ screen' = "Selection") \/ (screen = "ResultsDead" /\ screen' = "Selection") \/ (screen = "ErrorHidden" /\ screen' = "Selection") \/ (screen = "WrongPins" /\ screen' = "Selection")
YouChangePinsDuringRun == (screen = "Compositing" /\ screen' = "RunForOldPins") \/ (screen = "Analyzing" /\ screen' = "RunForOldPins")
OldRunFinishes == (screen = "RunForOldPins" /\ screen' = "WrongPins")
YouChangeSettings == (screen = "Results" /\ screen' = "Rerunning")
YouLeaveDuringRerun == (screen = "Rerunning" /\ screen' = "ResultsDead")
YouClearPins == (screen = "Selection" /\ screen' = "TooFewPins")
Next == YouPinTwoImages \/ YouPressAnalyze \/ GridReady \/ GridFails \/ AnalysisFinishes \/ AnalysisFails \/ RerunFails \/ YouChangePins
  \/ YouChangePinsDuringRun \/ OldRunFinishes \/ YouChangeSettings \/ YouLeaveDuringRerun \/ YouClearPins
ResultsDescribeTheCurrentPins == screen # "WrongPins"
ResultsPageStaysLive == screen # "ResultsDead"
ErrorsAreVisible == screen # "ErrorHidden"
====
