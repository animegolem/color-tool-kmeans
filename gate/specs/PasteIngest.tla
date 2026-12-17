---- MODULE PasteIngest ----
(* Pasting an image: App.svelte:240-288. Each paste saves its bytes, then activates the saved file.
   Atomicity: one action is one synchronous JS segment; each await resumption is its own action. *)
EXTENDS Naturals, FiniteSets
CONSTANTS MaxPaste, Variant

\* Everything that can be active is an integer, so TLC never compares unlike values.
\* 0 is nothing yet; 1..MaxPaste are pastes in the order made; Other is a still clicked in the bucket.
NoItem == 0
Other == MaxPaste + 1

Fixed == Variant = "fixed"
ActivateEarly == Variant = "mutActivateEarly"

VARIABLES active, intent, seq, inflight, saved, silent, notice, activeUnsaved
vars == <<active, intent, seq, inflight, saved, silent, notice, activeUnsaved>>

Init == active = NoItem /\ intent = NoItem /\ seq = 0 /\ inflight = {} /\ saved = {} /\ silent = FALSE /\ notice = FALSE /\ activeUnsaved = FALSE

\* App.svelte:266-284 handlePaste, then pasteImageBlob up to the save.
Paste ==
  /\ seq < MaxPaste
  /\ seq' = seq + 1 /\ intent' = seq + 1 /\ inflight' = inflight \cup {seq + 1}
  /\ IF ActivateEarly THEN active' = seq + 1 /\ activeUnsaved' = TRUE ELSE UNCHANGED <<active, activeUnsaved>>
  /\ UNCHANGED <<saved, silent, notice>>

\* App.svelte:247-263: after save_file, activate it, with nothing to say a newer paste or a click came since.
SaveDone(s) ==
  /\ s \in inflight
  /\ inflight' = inflight \ {s} /\ saved' = saved \cup {s}
  /\ active' = IF Fixed /\ intent # s THEN active ELSE s
  /\ UNCHANGED <<intent, seq, silent, notice, activeUnsaved>>

\* App.svelte:281-283: the failure is logged only.
SaveFail(s) ==
  /\ s \in inflight
  /\ inflight' = inflight \ {s}
  /\ silent' = (silent \/ ~Fixed) /\ notice' = (notice \/ Fixed)
  /\ UNCHANGED <<active, intent, seq, saved, activeUnsaved>>

\* MediaBucket click on a still already in the library: switchToFile, synchronous.
PickOther ==
  /\ active' = Other /\ intent' = Other
  /\ UNCHANGED <<seq, inflight, saved, silent, notice, activeUnsaved>>

SaveDoneAny == \E s \in inflight : SaveDone(s)
SaveFailAny == \E s \in inflight : SaveFail(s)

Next == Paste \/ PickOther \/ SaveDoneAny \/ SaveFailAny

Spec == Init /\ [][Next]_vars

\* H-A1: a pasted image becomes active only after its file is on disk.
ActiveIsSaved == ~activeUnsaved
\* F-A1: once every paste has settled, the last thing you did is what is active.
LastActionWins == (inflight = {} /\ intent \in saved \cup {Other}) => active = intent
\* F-A2: a failed paste says so.
FailedPasteIsShown == ~silent
====
