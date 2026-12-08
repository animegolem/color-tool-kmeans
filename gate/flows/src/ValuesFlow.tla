---- MODULE ValuesFlow ----
(* User flow: open Values, change levels, fail, remove. *)
VARIABLE screen
Init == screen = "NoMedia"
YouAddMedia == screen = "NoMedia" /\ screen' = "Requesting"
RequestFinishes == screen \in {"Requesting", "RetryingAlone"} /\ screen' = "Showing"
RequestFails == screen \in {"Requesting", "RetryingAlone"} /\ screen' = "Failed"
TheViewRetriesByItself == screen = "Failed" /\ screen' = "RetryingAlone"
YouChangeLevels == screen \in {"Showing", "Failed"} /\ screen' = "Requesting"
YouScrubAFrame == screen = "Showing" /\ screen' = "Requesting"
YouRemoveWhileRequesting == screen = "Requesting" /\ screen' = "Orphan"
LateResultArrives == screen = "Orphan" /\ screen' = "NoMedia"
YouRemoveTheMedia == screen = "Showing" /\ screen' = "NoMedia"
Next == YouAddMedia \/ RequestFinishes \/ RequestFails \/ TheViewRetriesByItself \/ YouChangeLevels \/ YouScrubAFrame \/ YouRemoveWhileRequesting \/ LateResultArrives \/ YouRemoveTheMedia
OnlyYouCanRetry == screen # "RetryingAlone"
NoResultOutlivesItsImage == screen # "Orphan"
====
