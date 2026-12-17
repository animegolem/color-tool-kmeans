---- MODULE JobRunner ----
(* Color Tool 2.0, the Job Runner (SPEC.org, ADR-0003). A design model: there is no code yet.

   There is no queue. The machine keeps three facts: what you want, what has arrived, and what is running.
   After every event, in the same step, Reconcile works out what should be running, starts it, and stops the rest.

   A "study" is one thing a page shows: a palette, a strip, a notan. Each has one current request, named by a
   version number that only goes up. Changing the Source or a setting makes a new version.

   One action is one event handled to the end in one go, including Reconcile. Stopping a worker is not instant:
   a stopping job keeps its seat until Stopped, and its result may already be on the way. *)
EXTENDS Naturals, FiniteSets

CONSTANTS Seats,     \* how many jobs may run at once
          MaxAsks,   \* how many times you ask for something new, or retry
          MaxMoves,  \* how many times you change page or close the Source
          Leave,     \* what happens to a page's work when you leave it: "pause" or "carryOn"
          Variant    \* "design", or the name of a planted fault

Studies == {"palette", "strip", "notan"}
Pages == {"colors", "values"}
PageOf == [palette |-> "colors", strip |-> "colors", notan |-> "values"]
Rank == [palette |-> 1, notan |-> 2, strip |-> 3]     \* quick things first
Ids == 1..8
Tries == 2                                            \* the first go, and one more by itself

VARIABLES page,     \* the page on screen
          want,     \* study -> the version you want, 0 for none
          shown,    \* study -> the version on screen, 0 for none. An older one stays up until the new one arrives
          fails,    \* study -> how often the wanted version has failed. At Tries it is over, until you press Retry
          running,  \* the jobs in seats: [id, study, ver, live]. live = FALSE means it was told to stop
          next,     \* the next version number
          asks, moves,
          blink     \* flips on every failure. Without it, a job that fails and restarts at once looks like no step
                    \* at all, and TLC cannot see an endless retry
vars == <<page, want, shown, fails, running, next, asks, moves, blink>>

OnPage(s, p) == PageOf[s] = p
Needed(w, sh, f, p) == {s \in Studies : /\ w[s] # 0 /\ sh[s] # w[s] /\ f[s] < Tries
                                        /\ Leave = "carryOn" \/ OnPage(s, p)}
Priority(s, p) == Rank[s] + (IF OnPage(s, p) \/ Variant = "ignorePage" THEN 0 ELSE 10)
LiveFor(run, s) == \E j \in run : j.live /\ j.study = s

(* What should be running now, as a function of the facts. *)
Reconcile(w, sh, f, p, run) ==
  LET need == Needed(w, sh, f, p)
      ahead(s, set) == Cardinality({t \in set : Priority(t, p) < Priority(s, p)})
      chosen == {s \in need : ahead(s, need) < Seats}
      still(j) == CASE Variant = "neverStop" -> TRUE
                    [] Variant = "neverPreempt" -> j.study \in need /\ j.ver = w[j.study]
                    [] OTHER -> j.study \in chosen /\ j.ver = w[j.study]
      kept == {[j EXCEPT !.live = j.live /\ still(j)] : j \in run}
      waiting == {s \in chosen : ~LiveFor(kept, s) \/ Variant = "startBlind"}
      free == IF Variant = "noLimit" THEN Cardinality(waiting)
              ELSE IF Cardinality(kept) >= Seats THEN 0 ELSE Seats - Cardinality(kept)
      starts == {s \in waiting : ahead(s, waiting) < free}
      open == {i \in Ids : \A j \in kept : j.id # i}
      idFor(s) == CHOOSE i \in open : Cardinality({k \in open : k < i}) = ahead(s, starts)
  IN kept \cup {[id |-> idFor(s), study |-> s, ver |-> w[s], live |-> TRUE] : s \in starts}

None == [s \in Studies |-> 0]
Init == /\ page = "colors" /\ want = None /\ shown = None /\ fails = None
        /\ running = {} /\ next = 1 /\ asks = 0 /\ moves = 0 /\ blink = FALSE

(* You open something, scrub, or change a setting: this study needs a new version. *)
Ask(s) ==
  /\ OnPage(s, page) /\ asks < MaxAsks
  /\ want' = [want EXCEPT ![s] = next] /\ next' = next + 1 /\ asks' = asks + 1
  /\ fails' = [fails EXCEPT ![s] = 0]
  /\ running' = Reconcile(want', shown, fails', page, running)
  /\ UNCHANGED <<page, shown, moves, blink>>

(* You press Retry on a failure that has had its tries. *)
Retry(s) ==
  /\ OnPage(s, page) /\ asks < MaxAsks /\ want[s] # 0 /\ fails[s] = Tries
  /\ fails' = [fails EXCEPT ![s] = 0] /\ asks' = asks + 1
  /\ running' = Reconcile(want, shown, fails', page, running)
  /\ UNCHANGED <<page, want, shown, next, moves, blink>>

(* You change page. Under "pause", work for the page you left stops and picks up when you return. Under "carryOn" it
   is still wanted, at a lower priority. *)
Go(p) ==
  /\ p # page /\ moves < MaxMoves /\ page' = p /\ moves' = moves + 1
  /\ running' = IF Variant = "forgetOnReturn" THEN {[j EXCEPT !.live = FALSE] : j \in running}
                ELSE Reconcile(want, shown, fails, p, running)
  /\ UNCHANGED <<want, shown, fails, next, asks, blink>>

(* You close the Source: nothing about it is wanted any more. *)
Close ==
  /\ moves < MaxMoves /\ want # None /\ moves' = moves + 1
  /\ want' = None /\ shown' = None /\ fails' = None
  /\ running' = Reconcile(None, None, None, page, running)
  /\ UNCHANGED <<page, next, asks, blink>>

(* A result arrives, from a live job or from one that was already being stopped. Only its version decides. *)
Finish(j) ==
  LET wanted == want[j.study] = j.ver \/ Variant = "showAnything"
  IN /\ shown' = IF wanted THEN [shown EXCEPT ![j.study] = j.ver] ELSE shown
     /\ running' = Reconcile(want, shown', fails, page, running \ {j})
     /\ UNCHANGED <<page, want, fails, next, asks, moves, blink>>

(* A job fails, or its worker crashes. It gets one more try by itself. After that the failure is shown, and waits. *)
Fail(j) ==
  /\ j.live
  /\ fails' = CASE want[j.study] # j.ver \/ Variant = "retryForever" -> fails
                [] Variant = "giveUpAtOnce" -> [fails EXCEPT ![j.study] = Tries]
                [] OTHER -> [fails EXCEPT ![j.study] = @ + 1]
  /\ running' = Reconcile(want, shown, fails', page, running \ {j})
  /\ blink' = ~blink
  /\ UNCHANGED <<page, want, shown, next, asks, moves>>

(* A stopped worker gives its seat back. *)
Stopped(j) ==
  /\ ~j.live
  /\ running' = IF Variant = "forgetOnStop" THEN running \ {j}
                ELSE Reconcile(want, shown, fails, page, running \ {j})
  /\ UNCHANGED <<page, want, shown, fails, next, asks, moves, blink>>

AskAny == \E s \in Studies : Ask(s)
RetryAny == \E s \in Studies : Retry(s)
GoAny == \E p \in Pages : Go(p)
FinishAny == \E j \in running : Finish(j)
FailAny == \E j \in running : Fail(j)
StoppedAny == \E j \in running : Stopped(j)
Next == AskAny \/ RetryAny \/ GoAny \/ Close \/ FinishAny \/ FailAny \/ StoppedAny

(* Assumed: every job that starts ends, one way or another. The code owes a time limit for that. *)
Ends(i) == \E j \in running : j.id = i /\ (Finish(j) \/ Fail(j) \/ Stopped(j))
Spec == Init /\ [][Next]_vars /\ \A i \in Ids : WF_vars(Ends(i))

----
Need == Needed(want, shown, fails, page)
Live(s) == LiveFor(running, s)

(* Never more jobs than seats, counting the ones still stopping. *)
WorkIsBounded == Cardinality(running) <= Seats
(* Nothing runs on that you have moved past. Under "pause", that includes work for a page you left. *)
NoStaleWork == \A j \in running : j.live => j.study \in Need /\ j.ver = want[j.study]
(* The same study never runs twice at once. *)
NoDoubleWork == \A j, k \in running : (j.live /\ k.live /\ j.study = k.study) => j = k
(* Work for the page you are on never waits behind work for a page you left. While any of that other work runs on,
   every waiting on-screen study already has a seat being freed for it. *)
OnScreenFirst ==
  LET held == {s \in Need : OnPage(s, page) /\ ~Live(s)}
  IN (\E j \in running : j.live /\ ~OnPage(j.study, page)) =>
       Cardinality(held) <= Cardinality({j \in running : ~j.live})
(* Nothing you asked for is forgotten: if something is waiting, every seat is busy. *)
NothingForgotten == (\E s \in Need : ~Live(s)) => Cardinality(running) >= Seats
(* What arrives on screen is what you want at that moment. *)
OnlyWantedArrives == [][\A s \in Studies : (shown'[s] # shown[s] /\ shown'[s] # 0) => shown'[s] = want'[s]]_vars
(* A failure is shown only after its second go, never after the first. *)
OneMoreTry == [][\A s \in Studies : (fails'[s] = Tries /\ fails[s] # Tries) => fails[s] = Tries - 1]_vars
(* Stop touching the app, and everything you asked for arrives or says it failed. Under "pause", that is everything on
   the page you are on. *)
SettlesWhenQuiet == <>[](Need = {})

----
(* Witnesses: each must be reachable, or the rules above could hold because nothing ever happens. *)
NeverFull == Cardinality({j \in running : j.live}) < Seats
NeverPreempts == ~\E j \in running : ~j.live /\ j.study \in Need /\ j.ver = want[j.study]
NeverLate == ~\E j \in running : want[j.study] # j.ver
NeverRecovers == ~\E s \in Studies : fails[s] = 1 /\ shown[s] = want[s] /\ want[s] # 0
NeverPaused == ~\E s \in Studies : want[s] # 0 /\ shown[s] # want[s] /\ fails[s] < Tries /\ ~OnPage(s, page) /\ ~Live(s)
====
