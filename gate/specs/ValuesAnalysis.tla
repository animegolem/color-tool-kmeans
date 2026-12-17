---- MODULE ValuesAnalysis ----
(* Values analysis, per image and level. Atomicity as in BatchAnalysis.
   Code: stores/value-analysis.ts, stores/image.ts, views/values/value-analysis-runner.svelte.ts,
   views/ValuesView.svelte. *)
EXTENDS Naturals, FiniteSets
CONSTANTS Images, Levels, L0, None, MaxTok, Variant

Fixed == Variant = "fixed"
NoTokenCheck == Variant = "mutNoToken"
NoPendingToken == Variant = "mutNoPendingToken"
Keys == Images \X Levels

VARIABLES images, active, level, st, cached, tok, next, runTok, owned, inflight, mounted, dirty, attempts, staleWrite
vars == <<images, active, level, st, cached, tok, next, runTok, owned, inflight, mounted, dirty, attempts, staleWrite>>

Settled == ~dirty

Init ==
  /\ images = {} /\ active = None /\ level = L0 /\ st = [k \in Keys |-> "none"] /\ cached = [k \in Keys |-> FALSE]
  /\ tok = [k \in Keys |-> 0] /\ next = 0 /\ runTok = 0 /\ owned = None /\ inflight = {}
  /\ mounted = TRUE /\ dirty = FALSE /\ attempts = 0 /\ staleWrite = FALSE

\* Pure helpers: what clearOwnedPending (value-analysis-runner.svelte.ts:69-78) leaves behind.
ClearTok == IF owned # None /\ tok[owned.k] = owned.store THEN [tok EXCEPT ![owned.k] = 0] ELSE tok
ClearSt == IF owned # None /\ tok[owned.k] = owned.store /\ st[owned.k] = "pending" THEN [st EXCEPT ![owned.k] = "none"] ELSE st

\* value-analysis-runner.svelte.ts:86-128 ensureAnalysis.
EnsureNext(k, s0, t0) ==
  /\ runTok' = runTok + 1 /\ next' = next + 1
  /\ tok' = IF NoPendingToken THEN t0 ELSE [t0 EXCEPT ![k] = next + 1]
  /\ st' = [s0 EXCEPT ![k] = "pending"]
  /\ owned' = [k |-> k, store |-> next + 1]
  /\ inflight' = inflight \cup {[k |-> k, run |-> runTok + 1, store |-> next + 1]}

\* stores/image.ts:163-200 setFile. A re-set of a known id invalidates that id.
SetFile(i) ==
  /\ Settled
  /\ mounted /\ i \notin images
  /\ images' = images \cup {i} /\ active' = i /\ dirty' = TRUE /\ attempts' = 0
  /\ UNCHANGED <<level, st, cached, tok, next, runTok, owned, inflight, mounted, staleWrite>>

SwitchTo(i) ==
  /\ Settled
  /\ i \in images /\ i # active
  /\ active' = i /\ dirty' = mounted /\ attempts' = 0
  /\ UNCHANGED <<images, level, st, cached, tok, next, runTok, owned, inflight, mounted, staleWrite>>

\* stores/image.ts:269-302: removeKeysForImage drops results and states, never the pending tokens.
Remove(i) ==
  /\ Settled
  /\ i \in images
  /\ images' = images \ {i}
  /\ cached' = [k \in Keys |-> IF k[1] = i THEN FALSE ELSE cached[k]]
  /\ st' = [k \in Keys |-> IF k[1] = i THEN "none" ELSE st[k]]
  /\ tok' = IF Fixed THEN [k \in Keys |-> IF k[1] = i THEN 0 ELSE tok[k]] ELSE tok
  /\ active' = IF active = i THEN (IF images' # {} THEN CHOOSE x \in images' : TRUE ELSE None) ELSE active
  /\ dirty' = mounted /\ attempts' = 0
  /\ UNCHANGED <<level, next, runTok, owned, inflight, mounted, staleWrite>>

\* value-analysis-runner.svelte.ts:159-172 updateLevels: re-requests explicitly.
SetLevel(l) ==
  /\ Settled
  /\ mounted /\ l # level /\ active # None /\ runTok < MaxTok /\ next < MaxTok
  /\ level' = l /\ dirty' = TRUE /\ attempts' = 1
  /\ EnsureNext(<<active, l>>, ClearSt, ClearTok)
  /\ UNCHANGED <<images, active, cached, mounted, staleWrite>>

\* ValuesView.svelte:208-221. With status error and no result, nothing stops a new attempt.
Effect ==
  /\ mounted /\ dirty /\ runTok < MaxTok /\ next < MaxTok
  /\ dirty' = FALSE
  /\ IF active = None
     THEN UNCHANGED <<st, cached, tok, next, runTok, owned, inflight, attempts>>
     ELSE LET k == <<active, level>> IN
          IF st[k] = "pending" \/ cached[k] \/ (Fixed /\ st[k] = "error")
          THEN UNCHANGED <<st, cached, tok, next, runTok, owned, inflight, attempts>>
          ELSE /\ EnsureNext(k, ClearSt, ClearTok)
               /\ attempts' = attempts + 1
               /\ UNCHANGED cached
  /\ UNCHANGED <<images, active, level, mounted, staleWrite>>

\* value-analysis-runner.svelte.ts:129-138 and stores/value-analysis.ts:121-130.
Complete(r) ==
  /\ Settled
  /\ r \in inflight
  /\ inflight' = inflight \ {r}
  /\ IF (r.run = runTok \/ NoTokenCheck) /\ (tok[r.k] = r.store \/ NoTokenCheck)
     THEN /\ tok' = [tok EXCEPT ![r.k] = 0] /\ cached' = [cached EXCEPT ![r.k] = TRUE] /\ st' = [st EXCEPT ![r.k] = "ready"]
          /\ staleWrite' = (staleWrite \/ r.run # runTok)
     ELSE UNCHANGED <<tok, cached, st, staleWrite>>
  /\ owned' = IF r.run = runTok THEN None ELSE owned
  /\ dirty' = (dirty \/ (r.run = runTok /\ mounted))
  /\ UNCHANGED <<images, active, level, next, runTok, mounted, attempts>>

Fail(r) ==
  /\ Settled
  /\ r \in inflight
  /\ inflight' = inflight \ {r}
  /\ IF r.run = runTok /\ tok[r.k] = r.store
     THEN tok' = [tok EXCEPT ![r.k] = 0] /\ st' = [st EXCEPT ![r.k] = "error"]
     ELSE UNCHANGED <<tok, st>>
  /\ owned' = IF r.run = runTok THEN None ELSE owned
  /\ dirty' = (dirty \/ (r.run = runTok /\ mounted))
  /\ UNCHANGED <<images, active, level, cached, next, runTok, mounted, attempts, staleWrite>>

\* value-analysis-runner.svelte.ts:80-84 cancelPending on unmount.
Unmount ==
  /\ Settled
  /\ mounted /\ runTok < MaxTok
  /\ mounted' = FALSE /\ runTok' = runTok + 1 /\ owned' = None /\ dirty' = FALSE
  /\ tok' = ClearTok /\ st' = ClearSt
  /\ UNCHANGED <<images, active, level, cached, next, inflight, attempts, staleWrite>>

Mount ==
  /\ Settled
  /\ ~mounted
  /\ mounted' = TRUE /\ dirty' = TRUE /\ attempts' = 0
  /\ UNCHANGED <<images, active, level, st, cached, tok, next, runTok, owned, inflight, staleWrite>>

(* Svelte flushes $effects in a microtask, so no timer, IPC result or user event can land between a
   store write and the effect it wakes: every other action carries the Settled guard. *)
CompleteAny == \E r \in inflight : Complete(r)
FailAny == \E r \in inflight : Fail(r)

Next ==
  \/ Effect
  \/ \E i \in Images : SetFile(i)
  \/ \E i \in Images : SwitchTo(i)
  \/ \E i \in Images : Remove(i)
  \/ \E l \in Levels : SetLevel(l)
  \/ Unmount \/ Mount
  \/ CompleteAny
  \/ FailAny

Spec == Init /\ [][Next]_vars

\* H-V1, H-V3: a superseded request never writes.
NoSupersededWrite == ~staleWrite
\* F-V2: no stored result outlives its image.
NoOrphanResult == \A k \in Keys : cached[k] => k[1] \in images
\* F-V1: a failure never starts another attempt on its own.
NoUnpromptedRetry == attempts <= 1
\* Pending always carries a token, so a completion can claim it.
PendingHasToken == \A k \in Keys : st[k] = "pending" => tok[k] # 0
====
