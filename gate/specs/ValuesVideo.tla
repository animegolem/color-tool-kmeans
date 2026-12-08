---- MODULE ValuesVideo ----
(* Values: the video request (probe) and the scrubber's debounced frame extraction.
   Atomicity: one action is one synchronous JS segment; a store .set and its subscribers are one action.
   Code: views/values/file-ingestion-values.svelte.ts, views/values/video-scrubber.svelte.ts, views/ValuesView.svelte:53-100,188-199. *)
EXTENDS Naturals, FiniteSets
CONSTANTS Videos, Times, T0, None, MaxTok, Variant

Fixed == Variant = "fixed"
NoGen == Variant = "mutNoGen"
NoToken == Variant = "mutNoToken"
NoRelease == Variant = "mutNoRelease"

VARIABLES vs, intent, gen, pending, probing, mounted, scrubPath, pos, dragPos, dragging, tok, timer, running,
          extracting, shown, silent, notice, staleProbe, staleExtract, openedAway
vars == <<vs, intent, gen, pending, probing, mounted, scrubPath, pos, dragPos, dragging, tok, timer, running,
          extracting, shown, silent, notice, staleProbe, staleExtract, openedAway>>

Quiet == probing = {} /\ timer = None /\ running = {} /\ ~dragging

Init ==
  /\ vs = None /\ intent = None /\ gen = 0 /\ pending = None /\ probing = {} /\ mounted = TRUE /\ scrubPath = None
  /\ pos = T0 /\ dragPos = None /\ dragging = FALSE /\ tok = 0 /\ timer = None /\ running = {} /\ extracting = FALSE
  /\ shown = None /\ silent = FALSE /\ notice = FALSE /\ staleProbe = FALSE /\ staleExtract = FALSE /\ openedAway = FALSE

\* file-ingestion-values.svelte.ts:65-76 handleVideoFile.
ClickVideo(v) ==
  /\ mounted /\ gen < MaxTok
  /\ IF vs = None THEN TRUE ELSE vs.v # v
  /\ IF pending = None THEN TRUE ELSE pending.v # v
  /\ gen' = gen + 1 /\ pending' = [v |-> v, g |-> gen + 1] /\ intent' = v
  /\ probing' = probing \cup {[v |-> v, g |-> gen + 1]}
  /\ UNCHANGED <<vs, mounted, scrubPath, pos, dragPos, dragging, tok, timer, running, extracting, shown, silent, notice, staleProbe, staleExtract, openedAway>>

\* MediaBucket click on a still: stores/image.ts:304-323 switchToFile clears videoState but never bumps the generation.
ClickStill ==
  /\ tok < MaxTok
  /\ vs' = None /\ intent' = "still" /\ scrubPath' = None /\ tok' = tok + 1 /\ timer' = None /\ extracting' = FALSE
  /\ shown' = None /\ pos' = T0 /\ dragging' = FALSE /\ dragPos' = None
  /\ gen' = IF Fixed THEN gen + 1 ELSE gen
  /\ pending' = IF Fixed THEN None ELSE pending
  /\ UNCHANGED <<probing, mounted, running, silent, notice, staleProbe, staleExtract, openedAway>>

\* file-ingestion-values.svelte.ts:49-59, then ValuesView.svelte:189-194 in the same store .set.
ProbeOk(r) ==
  /\ r \in probing /\ tok + 2 <= MaxTok
  /\ probing' = probing \ {r}
  /\ pending' = IF pending # None /\ pending.g = r.g THEN None ELSE pending
  /\ IF (r.g = gen \/ NoGen) /\ (~Fixed \/ mounted)
     THEN /\ vs' = [v |-> r.v, t |-> T0]
          /\ staleProbe' = (staleProbe \/ r.g # gen)
          /\ openedAway' = (openedAway \/ ~mounted)
          /\ IF mounted
             THEN /\ scrubPath' = r.v /\ pos' = T0 /\ tok' = tok + 2 /\ timer' = [v |-> r.v, t |-> T0, tok |-> tok + 2]
                  \* A different video replaces the one being dragged, so that drag is over.
                  /\ dragging' = FALSE /\ dragPos' = None
             ELSE UNCHANGED <<scrubPath, pos, tok, timer, dragging, dragPos>>
     ELSE UNCHANGED <<vs, staleProbe, openedAway, scrubPath, pos, tok, timer, dragging, dragPos>>
  /\ UNCHANGED <<intent, gen, mounted, running, extracting, shown, silent, notice, staleExtract>>

\* file-ingestion-values.svelte.ts:60-62: logged, nothing shown.
ProbeFail(r) ==
  /\ r \in probing
  /\ probing' = probing \ {r}
  /\ pending' = IF pending # None /\ pending.g = r.g THEN None ELSE pending
  /\ silent' = (silent \/ ~Fixed)
  /\ notice' = (notice \/ Fixed)
  /\ UNCHANGED <<vs, intent, gen, mounted, scrubPath, pos, dragPos, dragging, tok, timer, running, extracting, shown, staleProbe, staleExtract, openedAway>>

\* video-scrubber.svelte.ts:127-140.
DragStart ==
  /\ mounted /\ vs # None /\ ~dragging
  /\ dragging' = TRUE /\ dragPos' = pos
  /\ UNCHANGED <<vs, intent, gen, pending, probing, mounted, scrubPath, pos, tok, timer, running, extracting, shown, silent, notice, staleProbe, staleExtract, openedAway>>

DragInput(t) ==
  /\ dragging /\ t # pos
  /\ pos' = t /\ dragPos' = t
  /\ UNCHANGED <<vs, intent, gen, pending, probing, mounted, scrubPath, dragging, tok, timer, running, extracting, shown, silent, notice, staleProbe, staleExtract, openedAway>>

\* video-scrubber.svelte.ts:132-135 handleScrubEnd, :73-125 scheduleFrameExtract.
DragEnd ==
  /\ dragging /\ tok < MaxTok
  /\ dragging' = FALSE /\ dragPos' = None /\ tok' = tok + 1 /\ timer' = [v |-> vs.v, t |-> pos, tok |-> tok + 1] /\ notice' = FALSE
  /\ UNCHANGED <<vs, intent, gen, pending, probing, mounted, scrubPath, pos, running, extracting, shown, silent, staleProbe, staleExtract, openedAway>>

TimerFire ==
  /\ timer # None /\ mounted
  /\ running' = running \cup {timer} /\ timer' = None /\ extracting' = TRUE
  /\ UNCHANGED <<vs, intent, gen, pending, probing, mounted, scrubPath, pos, dragPos, dragging, tok, shown, silent, notice, staleProbe, staleExtract, openedAway>>

\* video-scrubber.svelte.ts:99-113, then updateVideoState: ValuesView.svelte:81-85 feeds :190 syncFromVideoState.
ExtractOk(r) ==
  /\ r \in running
  /\ running' = running \ {r}
  /\ IF (r.tok = tok \/ NoToken) /\ vs # None
     THEN /\ shown' = [v |-> r.v, t |-> r.t] /\ vs' = [vs EXCEPT !.t = r.t]
          /\ pos' = IF Fixed /\ dragging THEN pos ELSE r.t
          /\ extracting' = IF NoRelease THEN extracting ELSE FALSE
          /\ staleExtract' = (staleExtract \/ r.tok # tok)
     ELSE UNCHANGED <<shown, vs, pos, extracting, staleExtract>>
  /\ UNCHANGED <<intent, gen, pending, probing, mounted, scrubPath, dragPos, dragging, tok, timer, silent, notice, staleProbe, openedAway>>

\* video-scrubber.svelte.ts:114-118: logged, nothing shown.
ExtractFail(r) ==
  /\ r \in running
  /\ running' = running \ {r}
  /\ IF r.tok = tok
     THEN /\ extracting' = IF NoRelease THEN extracting ELSE FALSE
          /\ silent' = (silent \/ ~Fixed) /\ notice' = (notice \/ Fixed)
     ELSE UNCHANGED <<extracting, silent, notice>>
  /\ UNCHANGED <<vs, intent, gen, pending, probing, mounted, scrubPath, pos, dragPos, dragging, tok, timer, shown, staleProbe, staleExtract, openedAway>>

\* ValuesView.svelte:200-205: the scrubber is destroyed; the ingestion's probe is not.
Unmount ==
  /\ mounted /\ tok < MaxTok
  /\ mounted' = FALSE /\ tok' = tok + 1 /\ timer' = None /\ extracting' = FALSE /\ dragging' = FALSE /\ dragPos' = None
  /\ gen' = IF Fixed THEN gen + 1 ELSE gen
  /\ UNCHANGED <<vs, intent, pending, probing, scrubPath, pos, running, shown, silent, notice, staleProbe, staleExtract, openedAway>>

\* The Colors page moving the shared position while Values is away (video-controller.svelte.ts:717-724).
PositionMovedElsewhere(t) ==
  /\ ~mounted /\ vs # None /\ vs.t # t
  /\ vs' = [vs EXCEPT !.t = t]
  /\ UNCHANGED <<intent, gen, pending, probing, mounted, scrubPath, pos, dragPos, dragging, tok, timer, running, extracting, shown, silent, notice, staleProbe, staleExtract, openedAway>>

\* ValuesView.svelte:179,189-194: a new extract only when the frame is from another video.
Mount ==
  /\ ~mounted /\ tok < MaxTok
  /\ mounted' = TRUE
  /\ pos' = IF vs # None THEN vs.t ELSE T0
  /\ scrubPath' = IF vs # None THEN vs.v ELSE None
  /\ IF vs # None /\ (shown = None \/ shown.v # vs.v \/ (Fixed /\ shown.t # vs.t))
     THEN tok' = tok + 1 /\ timer' = [v |-> vs.v, t |-> vs.t, tok |-> tok + 1]
     ELSE UNCHANGED <<tok, timer>>
  /\ UNCHANGED <<vs, intent, gen, pending, probing, dragPos, dragging, running, extracting, shown, silent, notice, staleProbe, staleExtract, openedAway>>

ProbeOkAny == \E r \in probing : ProbeOk(r)
ProbeFailAny == \E r \in probing : ProbeFail(r)
ExtractOkAny == \E r \in running : ExtractOk(r)
ExtractFailAny == \E r \in running : ExtractFail(r)

Next ==
  \/ \E v \in Videos : ClickVideo(v)
  \/ ClickStill \/ DragStart \/ DragEnd \/ TimerFire \/ Unmount \/ Mount
  \/ \E t \in Times : DragInput(t)
  \/ \E t \in Times : PositionMovedElsewhere(t)
  \/ ProbeOkAny \/ ProbeFailAny \/ ExtractOkAny \/ ExtractFailAny

Spec == Init /\ [][Next]_vars

\* H-S1: a superseded probe never opens its video.
NoSupersededProbeApplies == ~staleProbe
\* H-S2: a superseded extraction never publishes a frame.
NoSupersededExtractPublishes == ~staleExtract
\* H-S3: "extracting" means an extraction is really running or due.
ExtractingHasWork == (mounted /\ extracting) => (timer # None \/ \E r \in running : r.tok = tok)
\* F-S1: while you drag, only you move the handle.
DragIsNotPulledBack == dragging => pos = dragPos
\* F-S2: a failed probe or extraction says so.
FailuresAreShown == ~silent
\* F-S3: at rest, the picture is the frame the scrubber shows.
FrameMatchesPosition == (mounted /\ Quiet /\ ~notice /\ vs # None /\ shown # None /\ shown.v = vs.v) => shown.t = pos
\* F-S4: once settled, a still clicked last stays.
LastIntentWins == (probing = {} /\ intent = "still") => vs = None
\* F-S5: leaving Values cancels a video still being opened.
NoVideoOpensAfterLeaving == ~openedAway
====
