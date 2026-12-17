---- MODULE VideoDecode ----
(* The Colors video controller: load, probe, debounced frame decode, restore from the session cache.
   Atomicity as in BatchAnalysis. Code: views/home/video-controller.svelte.ts. *)
EXTENDS Naturals, FiniteSets
CONSTANTS Videos, Times, T0, None, MaxTok, Variant

Fixed == Variant = "fixed"
NoTokenCheck == Variant = "mutNoToken"

VARIABLES sel, time, token, timer, running, decoding, shown, restoring, memo, analysis, queued, probe, staleShow
vars == <<sel, time, token, timer, running, decoding, shown, restoring, memo, analysis, queued, probe, staleShow>>

Quiescent == timer = None /\ running = {} /\ queued = None /\ probe = None

Init ==
  /\ sel = None /\ time = T0 /\ token = 0 /\ timer = None /\ running = {} /\ decoding = FALSE /\ shown = None
  /\ restoring = FALSE /\ memo = [v \in Videos |-> None] /\ analysis = [v \in Videos |-> None] /\ queued = None
  /\ probe = None /\ staleShow = FALSE

\* video-controller.svelte.ts:476-557 loadVideoSelection; :120-163 resetVideoState leaves frameDecoding alone.
Load(v) ==
  /\ v # sel /\ token + 2 <= MaxTok
  /\ memo' = IF sel # None THEN [memo EXCEPT ![sel] = time] ELSE memo
  /\ sel' = v /\ queued' = None /\ shown' = None
  /\ IF memo'[v] # None
     THEN /\ time' = memo'[v] /\ restoring' = TRUE /\ token' = token + 2
          /\ timer' = [v |-> v, t |-> memo'[v], tok |-> token + 2] /\ decoding' = TRUE /\ probe' = None
     ELSE /\ time' = T0 /\ token' = token + 1 /\ timer' = None /\ probe' = v
          /\ decoding' = IF Fixed THEN FALSE ELSE decoding
          /\ restoring' = IF Fixed THEN FALSE ELSE restoring
  /\ UNCHANGED <<running, analysis, staleShow>>

\* video-controller.svelte.ts:440-474 probeVideoDuration.
ProbeOk ==
  /\ probe # None /\ token < MaxTok
  /\ probe' = None /\ token' = token + 1 /\ timer' = [v |-> sel, t |-> time, tok |-> token + 1] /\ decoding' = TRUE
  /\ UNCHANGED <<sel, time, running, shown, restoring, memo, analysis, queued, staleShow>>

ProbeFail ==
  /\ probe # None
  /\ probe' = None
  /\ UNCHANGED <<sel, time, token, timer, running, decoding, shown, restoring, memo, analysis, queued, staleShow>>

\* video-controller.svelte.ts:603-615 stepVideoFrames and :381-438 scheduleVideoFrameDecode.
Step(t) ==
  /\ sel # None /\ probe = None /\ t # time /\ token < MaxTok
  /\ time' = t /\ token' = token + 1 /\ timer' = [v |-> sel, t |-> t, tok |-> token + 1] /\ decoding' = TRUE
  /\ restoring' = IF Fixed THEN FALSE ELSE restoring
  /\ UNCHANGED <<sel, running, shown, memo, analysis, queued, probe, staleShow>>

TimerFire ==
  /\ timer # None
  /\ running' = running \cup {timer} /\ timer' = None
  /\ UNCHANGED <<sel, time, token, decoding, shown, restoring, memo, analysis, queued, probe, staleShow>>

\* video-controller.svelte.ts:313-357: the restore flag is consumed by whichever decode finishes first.
Complete(r) ==
  /\ r \in running
  /\ running' = running \ {r}
  /\ IF r.tok = token \/ NoTokenCheck
     THEN /\ shown' = [v |-> r.v, t |-> r.t] /\ decoding' = FALSE /\ restoring' = FALSE
          /\ staleShow' = (staleShow \/ r.tok # token)
          /\ queued' = IF restoring /\ IF Fixed THEN analysis[r.v] = r.t ELSE analysis[r.v] # None
                       THEN queued ELSE [v |-> r.v, t |-> r.t]
     ELSE UNCHANGED <<shown, decoding, restoring, queued, staleShow>>
  /\ UNCHANGED <<sel, time, token, timer, memo, analysis, probe>>

Fail(r) ==
  /\ r \in running
  /\ running' = running \ {r}
  /\ decoding' = IF r.tok = token THEN FALSE ELSE decoding
  /\ UNCHANGED <<sel, time, token, timer, shown, restoring, memo, analysis, queued, probe, staleShow>>

\* The debounced analysis of a published frame (analysis-runner) finishing.
AnalysisDone ==
  /\ queued # None
  /\ analysis' = [analysis EXCEPT ![queued.v] = queued.t] /\ queued' = None
  /\ UNCHANGED <<sel, time, token, timer, running, decoding, shown, restoring, memo, probe, staleShow>>

\* video-controller.svelte.ts:597-601 clearVideoSelection.
Clear ==
  /\ sel # None /\ token < MaxTok
  /\ memo' = [memo EXCEPT ![sel] = time] /\ sel' = None /\ time' = T0 /\ token' = token + 1 /\ timer' = None
  /\ shown' = None /\ queued' = None /\ probe' = None
  /\ decoding' = IF Fixed THEN FALSE ELSE decoding
  /\ UNCHANGED <<running, restoring, analysis, staleShow>>

CompleteAny == \E r \in running : Complete(r)
FailAny == \E r \in running : Fail(r)

Next ==
  \/ \E v \in Videos : Load(v)
  \/ \E t \in Times : Step(t)
  \/ ProbeOk \/ ProbeFail \/ TimerFire \/ AnalysisDone \/ Clear
  \/ CompleteAny
  \/ FailAny

Spec == Init /\ [][Next]_vars

\* H-D1: a decode superseded by a new request never publishes.
NoSupersededPublish == ~staleShow
\* F-D1: "decoding" (which disables the frame controls) means a decode is really coming.
DecodingHasWork == decoding => (timer # None \/ \E r \in running : r.tok = token)
\* F-D2, F-D3: at rest, the palette belongs to the frame on screen.
PaletteMatchesFrame == (Quiescent /\ shown # None) => analysis[shown.v] = shown.t
====
