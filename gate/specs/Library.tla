---- MODULE Library ----
(* The media library: selection, the debounced video switch and its consumers. Atomicity as in BatchAnalysis.
   Code: stores/image.ts, services/view-subscriptions.ts, components/MediaBucket.svelte. *)
EXTENDS Naturals, FiniteSets
CONSTANTS Stills, Videos, None, Variant

Fixed == Variant = "fixed"
NoSuccessor == Variant = "mutNoSuccessor"
PromoteVideo == Variant = "mutPromoteVideo"
Items == Stills \cup Videos
Consumers == {"home", "values"}

VARIABLES images, active, timer, pending, view, loaded, lastClick, memo
vars == <<images, active, timer, pending, view, loaded, lastClick, memo>>

Init ==
  /\ images = Items /\ active = None /\ timer = None /\ pending = None /\ view = "home"
  /\ loaded = None /\ lastClick = None /\ memo = {}

\* MediaBucket.svelte:24-33 and stores/image.ts:304-323 switchToFile: the 150 ms timer survives this.
ClickStill(s) ==
  /\ s \in images
  /\ active' = s /\ loaded' = None /\ lastClick' = s
  /\ timer' = IF Fixed THEN None ELSE timer
  /\ pending' = IF Fixed THEN None ELSE pending
  /\ UNCHANGED <<images, view, memo>>

\* MediaBucket.svelte:27 refuses only on Exports; stores/image.ts:350-358 switchToVideo.
ClickVideo(v) ==
  /\ v \in images /\ view # "exports"
  /\ timer' = v /\ lastClick' = v
  /\ UNCHANGED <<images, active, pending, view, loaded, memo>>

\* stores/image.ts:354-357 publishes even with nobody subscribed. A mounted consumer's subscriber
\* (services/view-subscriptions.ts:12-24) runs inside the same store .set, so it is one action.
TimerFire ==
  /\ timer # None
  /\ timer' = None
  /\ IF view \in Consumers
     THEN /\ pending' = None
          /\ IF timer \in images
             THEN loaded' = timer /\ memo' = memo \cup {timer}
             ELSE UNCHANGED <<loaded, memo>>
     ELSE /\ pending' = IF Fixed THEN None ELSE timer
          /\ UNCHANGED <<loaded, memo>>
  /\ UNCHANGED <<images, active, view, lastClick>>

\* A consumer that mounts subscribes to the parked value and fires at once.
Nav(v) ==
  /\ v # view
  /\ view' = v
  /\ IF v \in Consumers /\ pending # None
     THEN /\ pending' = None
          /\ IF pending \in images
             THEN loaded' = pending /\ memo' = memo \cup {pending}
             ELSE UNCHANGED <<loaded, memo>>
     ELSE UNCHANGED <<pending, loaded, memo>>
  /\ UNCHANGED <<images, active, timer, lastClick>>

\* stores/image.ts:269-302 removeFile. The video session cache is cleared only by clearFile.
Remove(i) ==
  /\ i \in images
  /\ images' = images \ {i}
  /\ IF active = i
     THEN LET candidates == IF PromoteVideo THEN images' ELSE images' \cap Stills IN
          IF NoSuccessor
          THEN UNCHANGED active
          ELSE active' = IF candidates # {} THEN CHOOSE x \in candidates : TRUE ELSE None
     ELSE UNCHANGED active
  /\ loaded' = IF loaded = i \/ active = i THEN None ELSE loaded
  /\ memo' = IF Fixed THEN memo \ {i} ELSE memo
  /\ UNCHANGED <<timer, pending, view, lastClick>>

Next ==
  \/ \E s \in Stills : ClickStill(s)
  \/ \E v \in Videos : ClickVideo(v)
  \/ \E i \in Items : Remove(i)
  \/ TimerFire
  \/ \E v \in {"home", "values", "batch", "exports", "settings"} : Nav(v)

Spec == Init /\ [][Next]_vars

\* H-L1: selection never points outside the library.
ActiveInLibrary == active = None \/ active \in images
\* H-L3: a raw video is never promoted to the selected image.
ActiveIsNeverRawVideo == active \notin Videos
\* F-L1: when everything has settled, the last thing clicked is what is showing.
LastClickWins == (timer = None /\ pending = None /\ lastClick \in Stills) => loaded = None
\* F-L2: a video switch is never parked waiting for a page that may open later.
NoCarriedSwitch == pending # None => view \in Consumers
\* F-L4: the session cache only describes videos still in the library.
CacheFollowsLibrary == memo \subseteq images
====
