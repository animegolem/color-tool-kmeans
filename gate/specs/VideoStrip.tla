---- MODULE VideoStrip ----
(* The timeline strip on Colors: views/home/video-controller.svelte.ts.
   Atomicity: one action is one synchronous JS segment. A strip's .then, .catch and .finally run in one
   microtask drain, because each native reply arrives as its own task, so a reply is one action.
   HomeView is mounted throughout, so the strip-mode subscription (regenerateStrip) is live. *)
EXTENDS Naturals, FiniteSets
CONSTANTS Videos, Long, Modes, Barcode, None, MaxId, Variant

Fixed == Variant = "fixed"
NoStaleCheck == Variant = "mutNoStaleCheck"
NoRelease == Variant = "mutNoRelease"

VARIABLES sel, dur, probes, sid, nextId, pending, shownV, shownM, inflight, cache, mode, silent, notice
vars == <<sel, dur, probes, sid, nextId, pending, shownV, shownM, inflight, cache, mode, silent, notice>>

NoEntry == [has |-> FALSE, dur |-> FALSE, sid |-> 0, strip |-> FALSE, sm |-> None]

Init ==
  /\ sel = None /\ dur = FALSE /\ probes = {} /\ sid = 0 /\ nextId = 1 /\ pending = FALSE
  /\ shownV = None /\ shownM = None /\ inflight = {} /\ cache = [v \in Videos |-> NoEntry]
  /\ mode \in Modes /\ silent = FALSE /\ notice = FALSE

\* :202-275 scheduleVideoStripGeneration, given the strip id to use and whether a strip is already shown.
\* Returns the next values of pending, inflight, silent and notice as a record.
Sched(v, d, id, hasStrip, p, inf, m) ==
  IF v = None \/ p \/ ~d \/ hasStrip THEN [p |-> p, inf |-> inf, refused |-> FALSE]
  ELSE IF m = Barcode /\ v \in Long THEN [p |-> FALSE, inf |-> inf, refused |-> TRUE]   \* :227-232, logged only
  ELSE [p |-> TRUE, inf |-> inf \cup {[id |-> id, v |-> v, m |-> m]}, refused |-> FALSE]

\* :112-118 saveToCache: the outgoing video's length, ids and strip, if it has one.
Saved == IF sel = None THEN cache
         ELSE [cache EXCEPT ![sel] = [has |-> TRUE, dur |-> dur, sid |-> sid, strip |-> shownV # None, sm |-> shownM]]

\* :494-531 a video seen before this session: restored from the cache, with no probe, even when the cached
\* length is still zero (:510). Its strip id is the cached one (:515-518); its strip only if one was cached
\* (:519-522). No strip is scheduled. The fix probes when the length is unknown and schedules a missing strip.
LoadCached(v) ==
  /\ v # sel /\ cache[v].has
  /\ LET c == cache[v]
         keep == c.strip /\ (~Fixed \/ c.sm = mode)
         s == Sched(v, c.dur, c.sid, keep, FALSE, inflight, mode)
     IN /\ sel' = v /\ dur' = c.dur /\ sid' = c.sid
        /\ probes' = IF Fixed /\ ~c.dur THEN probes \cup {v} ELSE probes
        /\ shownV' = (IF keep THEN v ELSE None) /\ shownM' = (IF keep THEN c.sm ELSE None)
        /\ cache' = Saved
        /\ IF Fixed
             THEN /\ pending' = s.p /\ inflight' = s.inf /\ notice' = (notice \/ s.refused)
             ELSE /\ pending' = FALSE /\ UNCHANGED <<inflight, notice>>
        /\ UNCHANGED <<nextId, mode, silent>>

\* :533-556 a new video: reset, a fresh strip id, then the probe.
LoadNew(v) ==
  /\ v # sel /\ ~cache[v].has /\ nextId <= MaxId
  /\ sel' = v /\ dur' = FALSE /\ probes' = probes \cup {v} /\ sid' = nextId /\ nextId' = nextId + 1
  /\ pending' = FALSE /\ shownV' = None /\ shownM' = None /\ cache' = Saved
  /\ UNCHANGED <<inflight, mode, silent, notice>>

\* :440-462 a probe answers. For another video it is dropped (:444-447). For the video on screen the length
\* is set and the strip is scheduled if none is shown.
ProbeOk(v) ==
  /\ v \in probes /\ probes' = probes \ {v}
  /\ IF v # sel
       THEN UNCHANGED <<dur, pending, inflight, silent, notice>>
       ELSE LET s == Sched(sel, TRUE, sid, shownV # None, pending, inflight, mode)
            IN /\ dur' = TRUE /\ pending' = s.p /\ inflight' = s.inf
               /\ silent' = (silent \/ (s.refused /\ ~Fixed)) /\ notice' = (notice \/ (s.refused /\ Fixed))
  /\ UNCHANGED <<sel, sid, nextId, shownV, shownM, cache, mode>>

\* HomeView's strip-mode subscription, then :277-285 regenerateStrip on the current video only.
SetMode(m) ==
  /\ m # mode /\ mode' = m
  /\ IF sel = None \/ ~dur
       THEN UNCHANGED <<sid, nextId, pending, shownV, shownM, inflight, silent, notice>>
       ELSE /\ nextId <= MaxId
            /\ LET s == Sched(sel, TRUE, nextId, FALSE, FALSE, inflight, m)
               IN /\ sid' = nextId /\ nextId' = nextId + 1 /\ shownV' = None /\ shownM' = None
                  /\ pending' = s.p /\ inflight' = s.inf
                  /\ silent' = (silent \/ (s.refused /\ ~Fixed)) /\ notice' = (notice \/ (s.refused /\ Fixed))
  /\ UNCHANGED <<sel, dur, probes, cache>>

\* :246-247 isStale: a newer strip id, or another video. Ids are unique per video, so the path test is
\* defence in depth: the mutant removes both. The fix also drops a strip in a mode left since.
Stale(r) == ~NoStaleCheck /\ (r.id # sid \/ r.v # sel \/ (Fixed /\ r.m # mode))

\* :257-266 then :272-274: publish and cache it unless stale; release pending unless stale.
StripDone(r) ==
  /\ inflight' = inflight \ {r}
  /\ IF Stale(r)
       THEN UNCHANGED <<shownV, shownM, pending, cache>>
       ELSE /\ shownV' = r.v /\ shownM' = r.m /\ pending' = FALSE
            /\ cache' = [cache EXCEPT ![sel] = [has |-> TRUE, dur |-> dur, sid |-> sid, strip |-> TRUE, sm |-> r.m]]
  /\ UNCHANGED <<sel, dur, probes, sid, nextId, mode, silent, notice>>

\* :267-274 a failed strip is logged; nothing is shown and nothing will ask again.
StripFail(r) ==
  /\ inflight' = inflight \ {r}
  /\ pending' = IF Stale(r) \/ NoRelease THEN pending ELSE FALSE
  /\ silent' = (silent \/ (~Stale(r) /\ ~Fixed)) /\ notice' = (notice \/ (~Stale(r) /\ Fixed))
  /\ UNCHANGED <<sel, dur, probes, sid, nextId, shownV, shownM, cache, mode>>

LoadCachedAny == \E v \in Videos : LoadCached(v)
LoadNewAny == \E v \in Videos : LoadNew(v)
SetModeAny == \E m \in Modes : SetMode(m)
StripDoneAny == \E r \in inflight : StripDone(r)
StripFailAny == \E r \in inflight : StripFail(r)

ProbeOkAny == \E v \in probes : ProbeOk(v)

Next == LoadNewAny \/ LoadCachedAny \/ ProbeOkAny \/ SetModeAny \/ StripDoneAny \/ StripFailAny

Spec == Init /\ [][Next]_vars

Building == \E r \in inflight : r.id = sid /\ r.v = sel

\* H-T2: the strip on screen belongs to the video on screen.
StripIsForThisVideo == shownV = None \/ shownV = sel
\* H-T5: "Building strip…" shows only while that video's strip is being made.
NoStuckBuilding == pending => Building
\* F-T1: a video with a known length has a strip, or one on the way, or a reason it has none.
NoStripWithoutCause == (sel # None /\ dur /\ ~pending /\ ~Building /\ ~silent /\ ~notice) => shownV # None
\* F-T2: a strip that fails or is refused says so.
StripFailureIsShown == ~silent
\* F-T4: the video on screen knows its length, or is asking for it.
LengthIsKnownOrAsked == sel = None \/ dur \/ sel \in probes
\* F-T3: the strip shown is in the mode the user chose.
StripIsInThisMode == shownM = None \/ shownM = mode
====
