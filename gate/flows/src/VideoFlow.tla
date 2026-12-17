---- MODULE VideoFlow ----
(* User flow: open a video, probe, decode a frame, analyze, scrub, leave and return. *)
VARIABLE screen
Init == screen = "NoVideo"
YouOpenAVideo == (screen = "NoVideo" /\ screen' = "Probing")
ProbeSucceeds == (screen = "Probing" /\ screen' = "Decoding")
ProbeFails == (screen = "Probing" /\ screen' = "Unreadable")
DecodeFinishes == (screen = "Decoding" /\ screen' = "Analyzing") \/ (screen = "RestoreDecoding" /\ screen' = "Analyzed")
AnalysisFinishes == (screen = "Analyzing" /\ screen' = "Analyzed")
YouScrub == (screen = "Analyzed" /\ screen' = "Decoding")
YouLeaveVideo == (screen = "Analyzed" /\ screen' = "NoVideo") \/ (screen = "Unreadable" /\ screen' = "NoVideo") \/ (screen = "WrongPalette" /\ screen' = "NoVideo")
YouReturnToIt == (screen = "NoVideo" /\ screen' = "RestoreDecoding")
YouScrubDuringRestore == (screen = "RestoreDecoding" /\ screen' = "WrongPalette")
YouScrubAgain == (screen = "WrongPalette" /\ screen' = "Decoding")
YouOpenAnotherDuringDecode == (screen = "Decoding" /\ screen' = "DecodingOld")
SecondProbeFails == (screen = "DecodingOld" /\ screen' = "ControlsStuck")
SecondProbeSucceeds == (screen = "DecodingOld" /\ screen' = "Decoding")
YouLeaveStuck == (screen = "ControlsStuck" /\ screen' = "NoVideo")
Next == YouOpenAVideo \/ ProbeSucceeds \/ ProbeFails \/ DecodeFinishes \/ AnalysisFinishes \/ YouScrub \/ YouLeaveVideo \/ YouReturnToIt
  \/ YouScrubDuringRestore \/ YouScrubAgain \/ YouOpenAnotherDuringDecode \/ SecondProbeFails \/ SecondProbeSucceeds \/ YouLeaveStuck
PaletteMatchesFrame == screen # "WrongPalette"
ControlsNeverStick == screen # "ControlsStuck"
====
