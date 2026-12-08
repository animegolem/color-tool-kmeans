---- MODULE LibraryFlow ----
(* User flow: pick stills and videos in the media bucket, change page, remove, clear. *)
VARIABLE screen
Init == screen = "NothingSelected"
YouClickAStill == (screen = "NothingSelected" /\ screen' = "Still") \/ (screen = "Video" /\ screen' = "Still")
YouClickAVideo == (screen = "NothingSelected" /\ screen' = "VideoWaiting") \/ (screen = "Still" /\ screen' = "VideoWaiting") \/ (screen = "Video" /\ screen' = "VideoWaiting")
YouClickAVideoOnSettings == (screen = "Still" /\ screen' = "VideoParked") \/ (screen = "NothingSelected" /\ screen' = "VideoParked")
SwitchTimerEnds == (screen = "VideoWaiting" /\ screen' = "Video") \/ (screen = "StillClickedAfterVideo" /\ screen' = "VideoOverrodeClick")
YouClickStillWithin150ms == (screen = "VideoWaiting" /\ screen' = "StillClickedAfterVideo")
YouClickAgain == (screen = "VideoOverrodeClick" /\ screen' = "Still")
YouEnterColorsLater == (screen = "VideoParked" /\ screen' = "VideoSurprise")
YouNavigateOn == (screen = "VideoSurprise" /\ screen' = "Video")
YouRemoveTheSelection == (screen = "Still" /\ screen' = "NothingSelected") \/ (screen = "Video" /\ screen' = "NothingSelected")
YouClearAll == (screen = "Still" /\ screen' = "NothingSelected") \/ (screen = "Video" /\ screen' = "NothingSelected") \/ (screen = "VideoOverrodeClick" /\ screen' = "NothingSelected")
Next == YouClickAStill \/ YouClickAVideo \/ YouClickAVideoOnSettings \/ SwitchTimerEnds \/ YouClickStillWithin150ms \/ YouClickAgain \/ YouEnterColorsLater \/ YouNavigateOn \/ YouRemoveTheSelection \/ YouClearAll
LastClickWins == screen # "VideoOverrodeClick"
NoSurpriseVideoLoad == screen # "VideoSurprise"
====
