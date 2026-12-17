---- MODULE BatchAnalysis ----
(* Batch analysis: pins, the composite grid, and the k-means run behind it.
   Atomicity: one action is one synchronous JS segment. Every await resumption, timer fire and
   $effect flush is its own action; a store .set and its subscribers share one action.
   Code: tauri-app/src/lib/stores/multi-analysis.ts, views/batch/batch-runner.svelte.ts,
   views/BatchView.svelte. *)
EXTENDS Naturals, FiniteSets
CONSTANTS Images, Params, P0, None, MaxToken, Variant

Fixed == Variant = "fixed"
NoTokenCheck == Variant = "mutNoToken"

VARIABLES pins, status, result, composite, token, inflight, params, lastKey, debounce,
          mounted, pinDirty, paramDirty, prevPins, staleWrite
vars == <<pins, status, result, composite, token, inflight, params, lastKey, debounce,
          mounted, pinDirty, paramDirty, prevPins, staleWrite>>

InFlight == status \in {"compositing", "analyzing"}
Key(p, q) == [pins |-> p, param |-> q]
Current(r) == r.tok = token \/ NoTokenCheck
Live == status = "ready" \/ (Fixed /\ status = "error")
Quiescent == inflight = {} /\ debounce = None /\ ~pinDirty /\ ~paramDirty

Settled == ~pinDirty /\ ~paramDirty

Init ==
  /\ pins = {} /\ status = "idle" /\ result = None /\ composite = None /\ token = 0
  /\ inflight = {} /\ params = P0 /\ lastKey = None /\ debounce = None /\ mounted = TRUE
  /\ pinDirty = FALSE /\ paramDirty = FALSE /\ prevPins = {} /\ staleWrite = FALSE

\* multi-analysis.ts:16-24 togglePin. MediaBucket.svelte:106-115 keeps the button live during a run.
TogglePin(i) ==
  /\ Settled
  /\ (~Fixed \/ token < MaxToken)
  /\ pins' = IF i \in pins THEN pins \ {i} ELSE pins \cup {i}
  /\ status' = "idle" /\ result' = None /\ composite' = None
  /\ pinDirty' = mounted /\ paramDirty' = mounted
  /\ token' = IF Fixed THEN token + 1 ELSE token
  /\ debounce' = IF Fixed THEN None ELSE debounce
  /\ lastKey' = IF Fixed THEN None ELSE lastKey
  /\ UNCHANGED <<inflight, params, mounted, prevPins, staleWrite>>

\* BatchView.svelte:155-163: the status it reads was already set to idle by togglePin.
PinEffect ==
  /\ mounted /\ pinDirty /\ token < MaxToken
  /\ pinDirty' = FALSE /\ prevPins' = pins
  /\ IF pins # prevPins /\ (status = "ready" \/ InFlight)
     THEN /\ token' = token + 1 /\ debounce' = None /\ lastKey' = None /\ status' = "idle"
          /\ result' = None /\ composite' = None /\ paramDirty' = TRUE
     ELSE UNCHANGED <<token, debounce, lastKey, status, result, composite, paramDirty>>
  /\ UNCHANGED <<pins, inflight, params, mounted, staleWrite>>

\* BatchView.svelte:170-177 and batch-runner.svelte.ts:119-128 scheduleReanalysis.
ParamEffect ==
  /\ mounted /\ paramDirty
  /\ paramDirty' = FALSE
  /\ IF Live /\ result # None /\ Cardinality(pins) >= 2 /\ Key(pins, params) # lastKey
     THEN lastKey' = Key(pins, params) /\ debounce' = params
     ELSE UNCHANGED <<lastKey, debounce>>
  /\ UNCHANGED <<pins, status, result, composite, token, inflight, params, mounted, pinDirty, prevPins, staleWrite>>

\* BatchView.svelte:220-227 handleAnalyze, batch-runner.svelte.ts:203-226. Button exists only with no result.
Analyze ==
  /\ Settled
  /\ mounted /\ Cardinality(pins) >= 2 /\ ~InFlight /\ result = None /\ token < MaxToken
  /\ token' = token + 1 /\ status' = "compositing" /\ composite' = None
  /\ inflight' = inflight \cup {[kind |-> "compose", tok |-> token + 1, pins |-> pins, param |-> params]}
  /\ paramDirty' = TRUE
  /\ UNCHANGED <<pins, result, params, lastKey, debounce, mounted, pinDirty, prevPins, staleWrite>>

\* batch-runner.svelte.ts:226-246.
ComposeDone(r) ==
  /\ Settled
  /\ r \in inflight /\ r.kind = "compose"
  /\ IF Current(r)
     THEN /\ composite' = r.pins /\ status' = "analyzing"
          /\ inflight' = (inflight \ {r}) \cup {[r EXCEPT !.kind = "analyze"]}
          /\ staleWrite' = (staleWrite \/ r.tok # token) /\ paramDirty' = mounted
     ELSE /\ inflight' = inflight \ {r} /\ UNCHANGED <<composite, status, staleWrite, paramDirty>>
  /\ UNCHANGED <<pins, result, token, params, lastKey, debounce, mounted, pinDirty, prevPins>>

ComposeFail(r) ==
  /\ Settled
  /\ r \in inflight /\ r.kind = "compose"
  /\ inflight' = inflight \ {r}
  /\ status' = IF Current(r) THEN "error" ELSE status
  /\ paramDirty' = ((Current(r) /\ mounted) \/ paramDirty)
  /\ UNCHANGED <<pins, result, composite, token, params, lastKey, debounce, mounted, pinDirty, prevPins, staleWrite>>

\* batch-runner.svelte.ts:263-287 (first run) and :165-186 (re-analysis).
AnalyzeDone(r) ==
  /\ Settled
  /\ r \in inflight /\ r.kind \in {"analyze", "reanalyze"}
  /\ inflight' = inflight \ {r}
  /\ IF Current(r)
     THEN /\ result' = [pins |-> r.pins, param |-> r.param] /\ status' = "ready"
          /\ lastKey' = IF r.kind = "analyze" THEN Key(r.pins, r.param) ELSE lastKey
          /\ staleWrite' = (staleWrite \/ r.tok # token) /\ paramDirty' = mounted
     ELSE UNCHANGED <<result, status, lastKey, staleWrite, paramDirty>>
  /\ UNCHANGED <<pins, composite, token, params, debounce, mounted, pinDirty, prevPins>>

\* batch-runner.svelte.ts:191-197 and :291-296. BatchView.svelte:390 is the only place an error renders.
AnalyzeFail(r) ==
  /\ Settled
  /\ r \in inflight /\ r.kind \in {"analyze", "reanalyze"}
  /\ inflight' = inflight \ {r}
  /\ status' = IF Current(r) THEN "error" ELSE status
  /\ paramDirty' = ((Current(r) /\ mounted) \/ paramDirty)
  /\ UNCHANGED <<pins, result, composite, token, params, lastKey, debounce, mounted, pinDirty, prevPins, staleWrite>>

ChangeParam(p) ==
  /\ Settled
  /\ mounted /\ p # params
  /\ params' = p /\ paramDirty' = TRUE
  /\ UNCHANGED <<pins, status, result, composite, token, inflight, lastKey, debounce, mounted, pinDirty, prevPins, staleWrite>>

\* batch-runner.svelte.ts:125-127, 130-148 reanalyze.
DebounceFire ==
  /\ Settled
  /\ debounce # None /\ mounted /\ token < MaxToken
  /\ debounce' = None
  /\ IF composite = None
     THEN UNCHANGED <<token, status, inflight, paramDirty>>
     ELSE /\ token' = token + 1 /\ status' = "analyzing" /\ paramDirty' = TRUE
          /\ inflight' = inflight \cup {[kind |-> "reanalyze", tok |-> token + 1, pins |-> composite, param |-> debounce]}
  /\ UNCHANGED <<pins, result, composite, params, lastKey, mounted, pinDirty, prevPins, staleWrite>>

\* BatchView.svelte:128-132 onDestroy, batch-runner.svelte.ts:87-96 cancel.
Unmount ==
  /\ Settled
  /\ mounted /\ token < MaxToken
  /\ mounted' = FALSE /\ token' = token + 1 /\ debounce' = None
  /\ status' = IF InFlight THEN (IF Fixed /\ result # None THEN "ready" ELSE "idle") ELSE status
  /\ pinDirty' = FALSE /\ paramDirty' = FALSE
  /\ UNCHANGED <<pins, result, composite, inflight, params, lastKey, prevPins, staleWrite>>

\* BatchView.svelte:48-55 seeds the dedup key from the params of NOW, not those of the result.
Mount ==
  /\ Settled
  /\ ~mounted
  /\ mounted' = TRUE /\ prevPins' = pins /\ pinDirty' = TRUE /\ paramDirty' = TRUE
  /\ lastKey' = IF status = "ready" /\ result # None /\ Cardinality(pins) >= 2
                THEN IF Fixed THEN Key(result.pins, result.param) ELSE Key(pins, params)
                ELSE None
  /\ UNCHANGED <<pins, status, result, composite, token, inflight, params, debounce, staleWrite>>

(* Svelte flushes $effects in a microtask, so no timer, IPC result or user event can land between a
   store write and the effect it wakes: every other action carries the Settled guard. *)
ComposeDoneAny == \E r \in inflight : ComposeDone(r)
ComposeFailAny == \E r \in inflight : ComposeFail(r)
AnalyzeDoneAny == \E r \in inflight : AnalyzeDone(r)
AnalyzeFailAny == \E r \in inflight : AnalyzeFail(r)

Next ==
  \/ PinEffect \/ ParamEffect
  \/ \E i \in Images : TogglePin(i)
  \/ Analyze \/ DebounceFire \/ Unmount \/ Mount
  \/ ComposeDoneAny
  \/ ComposeFailAny
  \/ AnalyzeDoneAny
  \/ AnalyzeFailAny
  \/ \E p \in Params : ChangeParam(p)

Spec == Init /\ [][Next]_vars

\* H-B1, H-B2: a superseded run never writes.
NoSupersededWrite == ~staleWrite
\* F-B1: Ready means the result describes the images pinned now.
ReadyResultMatchesPins == status = "ready" => result # None /\ result.pins = pins
\* F-B2: a results page with nothing running can still react to its controls.
ResultsPageStaysLive == (mounted /\ Quiescent /\ result # None) => Live
\* F-B3: an error has somewhere to appear.
ResultErrorIsVisible == status = "error" => (result = None \/ Fixed)
\* F-B4: a settled Ready result was computed with the parameters on screen.
ReadyResultMatchesParams == (mounted /\ Quiescent /\ status = "ready") => result.param = params
====
