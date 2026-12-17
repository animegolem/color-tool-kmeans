---- MODULE ColorsAnalysis ----
(* Colors analysis: Home runner, analysis store, the Home $effect, and Exports' own runner.
   Atomicity as in BatchAnalysis.
   Code: stores/analysis.ts, stores/image.ts, views/home/analysis-runner.svelte.ts,
   views/home/file-ingestion.svelte.ts, views/HomeView.svelte, views/exports/colors-export-runner.svelte.ts. *)
EXTENDS Naturals, FiniteSets
CONSTANTS Images, Params, P0, None, MaxTok, Variant

Fixed == Variant = "fixed"
NoTokenCheck == Variant = "mutNoToken"
NoCancelReset == Variant = "mutNoCancelReset"

VARIABLES images, active, params, view, astate, cache, pendingTok, nextTok, runTok, owned,
          debounce, lastKey, intent, inflight, dirty, exportBusy, attempts, staleHomeWrite, clobbered
vars == <<images, active, params, view, astate, cache, pendingTok, nextTok, runTok, owned,
          debounce, lastKey, intent, inflight, dirty, exportBusy, attempts, staleHomeWrite, clobbered>>

Key(i, p) == [img |-> i, param |-> p]
Quiescent == inflight = {} /\ debounce = None /\ ~dirty
Cached(i) == IF Fixed THEN cache[i] = params ELSE cache[i] # None
AfterCancelTok == IF owned # 0 /\ pendingTok = owned /\ ~NoCancelReset THEN 0 ELSE pendingTok
AfterCancelState == IF owned # 0 /\ pendingTok = owned /\ astate = "pending" /\ ~NoCancelReset THEN "idle" ELSE astate
Bookkeeping == UNCHANGED <<staleHomeWrite, clobbered>>

Settled == ~dirty

Init ==
  /\ images = {} /\ active = None /\ params = P0 /\ view = "home" /\ astate = "idle"
  /\ cache = [i \in Images |-> None] /\ pendingTok = 0 /\ nextTok = 0 /\ runTok = 0 /\ owned = 0
  /\ debounce = None /\ lastKey = None /\ intent = None /\ inflight = {} /\ dirty = FALSE
  /\ exportBusy = FALSE /\ attempts = 0 /\ staleHomeWrite = FALSE /\ clobbered = FALSE

\* file-ingestion.svelte.ts:111-147 ingestSelection(activate=true): cancel, setFile, schedule in one segment.
AddStill(i) ==
  /\ Settled
  /\ view = "home" /\ runTok < MaxTok
  /\ images' = images \cup {i} /\ active' = i /\ runTok' = runTok + 1 /\ owned' = 0
  /\ LET hit == Cached(i)
         s == IF hit THEN "ready" ELSE "idle"
         lk == IF Fixed THEN None ELSE lastKey
     IN /\ astate' = s /\ pendingTok' = IF hit THEN AfterCancelTok ELSE 0
        /\ IF Key(i, params) = lk /\ s # "error"
           THEN debounce' = None /\ lastKey' = lk
           ELSE debounce' = Key(i, params) /\ lastKey' = Key(i, params)
  /\ dirty' = TRUE /\ attempts' = 0
  /\ UNCHANGED <<params, view, cache, nextTok, intent, inflight, exportBusy>> /\ Bookkeeping

\* file-ingestion.svelte.ts:117 cancels first, even for a file that is only appended.
\* analysis-runner.svelte.ts:68-85 cancelPending clears the timer but keeps lastRequestKey.
IngestAppend(i) ==
  /\ Settled
  /\ view = "home" /\ runTok < MaxTok /\ i \notin images
  /\ images' = images \cup {i} /\ runTok' = runTok + 1 /\ owned' = 0 /\ debounce' = None
  /\ astate' = AfterCancelState /\ pendingTok' = AfterCancelTok
  /\ lastKey' = IF Fixed THEN None ELSE lastKey
  /\ dirty' = TRUE
  /\ UNCHANGED <<active, params, view, cache, nextTok, intent, inflight, exportBusy, attempts>> /\ Bookkeeping

\* stores/image.ts:304-323 switchToFile.
SwitchTo(i) ==
  /\ Settled
  /\ i \in images /\ i # active
  /\ active' = i
  /\ astate' = IF Cached(i) THEN "ready" ELSE "idle"
  /\ pendingTok' = IF Cached(i) THEN pendingTok ELSE 0
  /\ dirty' = (view = "home") /\ attempts' = 0
  /\ UNCHANGED <<images, params, view, cache, nextTok, runTok, owned, debounce, lastKey, intent, inflight, exportBusy>> /\ Bookkeeping

\* stores/image.ts:269-302 removeFile.
Remove(i) ==
  /\ Settled
  /\ i \in images
  /\ images' = images \ {i} /\ cache' = [cache EXCEPT ![i] = None]
  /\ IF active = i
     THEN IF images' # {}
          THEN LET j == CHOOSE x \in images' : TRUE IN
               /\ active' = j /\ astate' = IF cache[j] # None THEN "ready" ELSE "idle"
               /\ pendingTok' = IF cache[j] # None THEN pendingTok ELSE 0
          ELSE active' = None /\ astate' = "idle" /\ pendingTok' = 0
     ELSE UNCHANGED <<active, astate, pendingTok>>
  /\ dirty' = (view = "home") /\ attempts' = 0
  /\ UNCHANGED <<params, view, nextTok, runTok, owned, debounce, lastKey, intent, inflight, exportBusy>> /\ Bookkeeping

SetParam(p) ==
  /\ Settled
  /\ view = "home" /\ p # params
  /\ params' = p /\ dirty' = TRUE /\ attempts' = 0
  /\ UNCHANGED <<images, active, view, astate, cache, pendingTok, nextTok, runTok, owned, debounce, lastKey, intent, inflight, exportBusy>> /\ Bookkeeping

\* HomeView.svelte:498-529 the analysis $effect; analysis-runner.svelte.ts:110-140 scheduleAnalysisWith.
Effect ==
  /\ view = "home" /\ dirty /\ runTok < MaxTok
  /\ dirty' = FALSE
  /\ IF active = None
     THEN /\ intent' = None /\ runTok' = runTok + 1 /\ owned' = 0 /\ debounce' = None
          /\ astate' = AfterCancelState /\ pendingTok' = AfterCancelTok /\ UNCHANGED lastKey
     ELSE IF astate = "error"
          THEN UNCHANGED <<intent, runTok, owned, debounce, astate, pendingTok, lastKey>>
          ELSE LET next == Key(active, params)
                   changed == intent # next
                   lk == IF changed THEN None ELSE lastKey
               IN /\ intent' = next
                  /\ runTok' = IF changed THEN runTok + 1 ELSE runTok
                  /\ owned' = IF changed THEN 0 ELSE owned
                  /\ astate' = IF changed THEN AfterCancelState ELSE astate
                  /\ pendingTok' = IF changed THEN AfterCancelTok ELSE pendingTok
                  /\ IF next = lk
                     THEN lastKey' = lk /\ debounce' = IF changed THEN None ELSE debounce
                     ELSE lastKey' = next /\ debounce' = next
  /\ UNCHANGED <<images, active, params, view, cache, nextTok, inflight, exportBusy, attempts>> /\ Bookkeeping

\* analysis-runner.svelte.ts:142-160 runAnalysis.
DebounceFire ==
  /\ Settled
  /\ view = "home" /\ debounce # None /\ runTok < MaxTok /\ nextTok < MaxTok
  /\ runTok' = runTok + 1 /\ nextTok' = nextTok + 1 /\ pendingTok' = nextTok + 1
  /\ astate' = "pending" /\ owned' = nextTok + 1 /\ debounce' = None /\ dirty' = TRUE
  /\ inflight' = inflight \cup {[who |-> "home", tok |-> runTok + 1, store |-> nextTok + 1, img |-> debounce.img, param |-> debounce.param]}
  /\ UNCHANGED <<images, active, params, view, cache, lastKey, intent, exportBusy, attempts>> /\ Bookkeeping

\* analysis-runner.svelte.ts:183-188 and stores/analysis.ts:84-95.
HomeDone(r) ==
  /\ Settled
  /\ r \in inflight /\ r.who = "home"
  /\ inflight' = inflight \ {r}
  /\ IF (r.tok = runTok \/ NoTokenCheck) /\ (pendingTok = r.store \/ NoTokenCheck)
     THEN /\ cache' = [cache EXCEPT ![r.img] = r.param] /\ astate' = "ready" /\ pendingTok' = 0
          /\ staleHomeWrite' = (staleHomeWrite \/ r.tok # runTok)
     ELSE UNCHANGED <<cache, astate, pendingTok, staleHomeWrite>>
  /\ owned' = IF r.tok = runTok THEN 0 ELSE owned
  /\ dirty' = (dirty \/ (r.tok = runTok /\ view = "home"))
  /\ UNCHANGED <<images, active, params, view, nextTok, runTok, debounce, lastKey, intent, exportBusy, attempts, clobbered>>

HomeFail(r) ==
  /\ Settled
  /\ r \in inflight /\ r.who = "home"
  /\ inflight' = inflight \ {r}
  /\ IF r.tok = runTok /\ pendingTok = r.store
     THEN astate' = "error" /\ pendingTok' = 0
     ELSE UNCHANGED <<astate, pendingTok>>
  /\ owned' = IF r.tok = runTok THEN 0 ELSE owned
  /\ dirty' = (dirty \/ (r.tok = runTok /\ view = "home"))
  /\ UNCHANGED <<images, active, params, view, cache, nextTok, runTok, debounce, lastKey, intent, exportBusy, attempts>> /\ Bookkeeping

\* HomeView.svelte:494-496 onDestroy cancels.
LeaveHome(v) ==
  /\ Settled
  /\ view = "home" /\ runTok < MaxTok
  /\ view' = v /\ runTok' = runTok + 1 /\ owned' = 0 /\ debounce' = None /\ dirty' = FALSE
  /\ astate' = AfterCancelState /\ pendingTok' = AfterCancelTok
  /\ UNCHANGED <<images, active, params, cache, nextTok, lastKey, intent, inflight, exportBusy, attempts>> /\ Bookkeeping

\* HomeView.svelte:197-204 seeds both dedup keys from NOW's params whenever any result is cached.
EnterHome ==
  /\ Settled
  /\ view # "home"
  /\ view' = "home" /\ dirty' = TRUE /\ owned' = 0 /\ debounce' = None /\ attempts' = 0
  /\ LET seeded == active # None /\ IF Fixed THEN cache[active] = params ELSE cache[active] # None
         k == IF seeded THEN Key(active, params) ELSE None
     IN lastKey' = k /\ intent' = k
  /\ UNCHANGED <<images, active, params, astate, cache, pendingTok, nextTok, runTok, inflight, exportBusy>> /\ Bookkeeping

SwapOther(v) ==
  /\ Settled
  /\ view \in {"exports", "other"} /\ view # v
  /\ view' = v
  /\ UNCHANGED <<images, active, params, astate, cache, pendingTok, nextTok, runTok, owned, debounce, lastKey, intent, inflight, dirty, exportBusy, attempts>> /\ Bookkeeping

\* colors-export-runner.svelte.ts:96-119 ensureColorAnalysis. The store token is discarded at :102.
ExportStart ==
  /\ Settled
  /\ view = "exports" /\ active # None /\ cache[active] = None /\ ~exportBusy /\ astate # "pending" /\ nextTok < MaxTok
  /\ (Fixed => astate # "error")
  /\ exportBusy' = TRUE /\ nextTok' = nextTok + 1 /\ pendingTok' = nextTok + 1 /\ astate' = "pending"
  /\ attempts' = attempts + 1
  /\ inflight' = inflight \cup {[who |-> "exports", tok |-> 0, store |-> nextTok + 1, img |-> active, param |-> params]}
  /\ UNCHANGED <<images, active, params, view, cache, runTok, owned, debounce, lastKey, intent, dirty>> /\ Bookkeeping

\* colors-export-runner.svelte.ts:112 writes with no token: stores/analysis.ts:84-89 lets it through.
ExportDone(r) ==
  /\ Settled
  /\ r \in inflight /\ r.who = "exports"
  /\ inflight' = inflight \ {r} /\ exportBusy' = FALSE
  /\ clobbered' = (clobbered \/ (~Fixed /\ pendingTok # r.store /\ pendingTok # 0))
  /\ IF Fixed /\ pendingTok # r.store
     THEN UNCHANGED <<cache, astate, pendingTok>>
     ELSE cache' = [cache EXCEPT ![r.img] = r.param] /\ astate' = "ready" /\ pendingTok' = 0
  /\ dirty' = (dirty \/ view = "home")
  /\ UNCHANGED <<images, active, params, view, nextTok, runTok, owned, debounce, lastKey, intent, attempts, staleHomeWrite>>

ExportFail(r) ==
  /\ Settled
  /\ r \in inflight /\ r.who = "exports"
  /\ inflight' = inflight \ {r} /\ exportBusy' = FALSE
  /\ clobbered' = (clobbered \/ (~Fixed /\ pendingTok # r.store /\ pendingTok # 0))
  /\ IF Fixed /\ pendingTok # r.store
     THEN UNCHANGED <<astate, pendingTok>>
     ELSE astate' = "error" /\ pendingTok' = 0
  /\ dirty' = (dirty \/ view = "home")
  /\ UNCHANGED <<images, active, params, view, cache, nextTok, runTok, owned, debounce, lastKey, intent, attempts, staleHomeWrite>>

(* Svelte flushes $effects in a microtask, so no timer, IPC result or user event can land between a
   store write and the effect it wakes: every other action carries the Settled guard. *)
HomeDoneAny == \E r \in inflight : HomeDone(r)
HomeFailAny == \E r \in inflight : HomeFail(r)
ExportDoneAny == \E r \in inflight : ExportDone(r)
ExportFailAny == \E r \in inflight : ExportFail(r)

Next ==
  \/ Effect
  \/ \E i \in Images : AddStill(i)
  \/ \E i \in Images : IngestAppend(i)
  \/ \E i \in Images : SwitchTo(i)
  \/ \E i \in Images : Remove(i)
  \/ \E p \in Params : SetParam(p)
  \/ DebounceFire \/ EnterHome \/ ExportStart
  \/ \E v \in {"exports", "other"} : LeaveHome(v)
  \/ \E v \in {"exports", "other"} : SwapOther(v)
  \/ HomeDoneAny
  \/ HomeFailAny
  \/ ExportDoneAny
  \/ ExportFailAny

Spec == Init /\ [][Next]_vars

\* H-C1, H-C2: a superseded Home run never writes.
HomeSupersededNeverWrites == ~staleHomeWrite
\* F-C3: an Exports completion never takes the pending slot from a newer owner.
ExportsRespectsOwnership == ~clobbered
\* F-C2: a settled Ready on Colors was computed with the parameters on screen.
ReadyMatchesIntent == (view = "home" /\ Quiescent /\ astate = "ready" /\ active # None) => cache[active] = params
\* F-C1: with nothing pending and no error, the active image has an analysis.
NoLostAnalysis == (view = "home" /\ Quiescent /\ active # None /\ astate # "error") => cache[active] # None
\* F-C5: a failure never starts another attempt on its own.
NoUnpromptedRetry == attempts <= 1
\* Pending always has a live owner, so the spinner can end.
PendingHasOwner == astate = "pending" => \E r \in inflight : r.store = pendingTok
====
