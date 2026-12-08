---- MODULE Prefs ----
(* Preference persistence: debounced store subscriptions feeding one serial queue.
   Atomicity as in BatchAnalysis. Code: stores/preferences.ts, stores/prefs.ts. *)
EXTENDS Naturals, Sequences
CONSTANTS Values, Default, None, MaxQueue, Variant

Fixed == Variant = "fixed"
HydrateWrites == Variant = "mutHydrateWrites"

VARIABLES screen, disk, timer, queue, resetting, hydrateWrote
vars == <<screen, disk, timer, queue, resetting, hydrateWrote>>

Init == screen = Default /\ disk = Default /\ timer = None /\ queue = <<>> /\ resetting = "no" /\ hydrateWrote = FALSE

\* stores/preferences.ts:143-169 persistStore.
Edit(v) ==
  /\ v # screen
  /\ (Fixed => resetting = "no")
  /\ screen' = v /\ timer' = v
  /\ UNCHANGED <<disk, queue, resetting, hydrateWrote>>

Fire ==
  /\ timer # None /\ Len(queue) < MaxQueue
  /\ queue' = Append(queue, timer) /\ timer' = None
  /\ UNCHANGED <<screen, disk, resetting, hydrateWrote>>

\* stores/preferences.ts:129-139 resetAndHydratePreferences never touches the persistStore timers.
ResetStart ==
  /\ resetting = "no" /\ Len(queue) < MaxQueue
  /\ queue' = Append(queue, "reset") /\ resetting' = "queued"
  /\ timer' = IF Fixed THEN None ELSE timer
  /\ UNCHANGED <<screen, disk, hydrateWrote>>

\* stores/prefs.ts:39-50 serialize: one task at a time.
Process ==
  /\ queue # <<>>
  /\ queue' = Tail(queue)
  /\ IF Head(queue) = "reset"
     THEN disk' = Default /\ resetting' = "written"
     ELSE disk' = Head(queue) /\ UNCHANGED resetting
  /\ UNCHANGED <<screen, timer, hydrateWrote>>

\* stores/preferences.ts:64-117: hydrate sets hydratingPreferences, so subscribers write nothing.
Hydrate ==
  /\ resetting = "written"
  /\ screen' = Default /\ resetting' = "no"
  /\ timer' = IF Fixed THEN None ELSE IF HydrateWrites THEN Default ELSE timer
  /\ hydrateWrote' = (hydrateWrote \/ HydrateWrites)
  /\ UNCHANGED <<disk, queue>>

Next ==
  \/ \E v \in Values : Edit(v)
  \/ Fire \/ ResetStart \/ Process \/ Hydrate

Spec == Init /\ [][Next]_vars

\* H-P2: hydrating from disk writes nothing back.
HydrateNeverWrites == ~hydrateWrote
\* F-P1: once everything has settled, disk and screen agree.
DiskMatchesScreen == (timer = None /\ queue = <<>> /\ resetting = "no") => disk = screen
====
