---- MODULE Source ----
(* Color Tool 2.0: which picture is on screen, and whether the palette under it belongs to it. Slice 1: one picture
   at a time, no library yet.

   You open a picture. While it is being decoded, the one already on screen stays. Only the newest picture you asked
   for can replace it. A picture that cannot be read says so, and the one on screen stays.

   The palette is work for the Job Runner (JobRunner.tla), so here it is abstract: a set of requests that may still
   answer, each for one picture and one version of the settings. A changed setting keeps the old palette up, marked
   old, until the new one arrives. A new picture is different: the old palette is cleared first, so a palette is never
   shown under a picture it was not made from.

   One action is one event handled to the end. Decoding is not instant, and a decode you have moved past may still
   answer. Its answer is then ignored. *)
EXTENDS Naturals, FiniteSets

CONSTANTS MaxOpens,     \* how many pictures you open
          MaxSettings,  \* how many times you change a setting
          Variant       \* "design", or the name of a planted fault

None == [pic |-> 0, set |-> 0]

VARIABLES shown,    \* the picture on screen, 0 for none. Pictures are numbered in the order you open them
          opening,  \* the picture being decoded that you still want, 0 for none
          decoding, \* every picture whose decode has not answered, wanted or not
          failed,   \* the picture you last opened, if it could not be read; 0 otherwise
          setv,     \* the version of the settings
          palette,  \* the palette on screen: the picture and settings it was made from, or None
          asked,    \* palette requests that may still answer
          opens, sets
vars == <<shown, opening, decoding, failed, setv, palette, asked, opens, sets>>

Init == /\ shown = 0 /\ opening = 0 /\ decoding = {} /\ failed = 0 /\ setv = 1
        /\ palette = None /\ asked = {} /\ opens = 0 /\ sets = 0

(* You open a picture: drop it, paste it or choose it. It replaces any picture still being decoded. *)
Open == /\ opens < MaxOpens
        /\ opens' = opens + 1
        /\ opening' = opens + 1
        /\ decoding' = decoding \cup {opens + 1}
        /\ failed' = 0
        /\ UNCHANGED <<shown, setv, palette, asked, sets>>

(* A decode answers with a picture. Only the newest one you asked for goes on screen, and its old palette goes. *)
Decoded(i) ==
  /\ i \in decoding
  /\ decoding' = decoding \ {i}
  /\ IF i = opening \/ (Variant = "acceptLate" /\ i > 0)
     THEN /\ shown' = i
          /\ opening' = IF i = opening THEN 0 ELSE opening
          /\ palette' = IF Variant = "keepOldPalette" THEN palette ELSE None
          /\ asked' = asked \cup {[pic |-> i, set |-> setv]}
     ELSE UNCHANGED <<shown, opening, palette, asked>>
  /\ UNCHANGED <<failed, setv, opens, sets>>

(* A decode answers that the file is not a picture it can read. *)
Unreadable(i) ==
  /\ i \in decoding
  /\ decoding' = decoding \ {i}
  /\ IF i = opening \/ Variant = "failLate"
     THEN /\ failed' = i
          /\ opening' = IF i = opening THEN 0 ELSE opening
          /\ IF Variant = "clearOnFail" THEN shown' = 0 /\ palette' = None ELSE UNCHANGED <<shown, palette>>
     ELSE UNCHANGED <<failed, opening, shown, palette>>
  /\ UNCHANGED <<setv, asked, opens, sets>>

(* You change a setting: the number of colours, how many of the largest to skip, how close to merge. *)
Set == /\ sets < MaxSettings
       /\ sets' = sets + 1
       /\ setv' = setv + 1
       /\ asked' = IF shown # 0 /\ Variant # "forgetSettings" THEN asked \cup {[pic |-> shown, set |-> setv + 1]}
                   ELSE asked
       /\ UNCHANGED <<shown, opening, decoding, failed, palette, opens>>

(* A palette request answers. It goes on screen only if it is for the picture and the settings on screen now. *)
Arrives(r) ==
  /\ r \in asked
  /\ asked' = asked \ {r}
  /\ palette' = IF (r.pic = shown /\ r.set = setv) \/ Variant = "showAnything" THEN r ELSE palette
  /\ UNCHANGED <<shown, opening, decoding, failed, setv, opens, sets>>

Next == \/ Open \/ Set
        \/ \E i \in decoding : Decoded(i) \/ Unreadable(i)
        \/ \E r \in asked : Arrives(r)
Spec == Init /\ [][Next]_vars /\ \A i \in 1..MaxOpens : WF_vars(Decoded(i) \/ Unreadable(i))
                              /\ \A r \in [pic : 1..MaxOpens, set : 1..MaxSettings + 1] : WF_vars(Arrives(r))

(* ---- The rules ---- *)

(* The palette on screen was made from the picture on screen. It may be for older settings, and is then shown old. *)
PaletteIsThisPicture == palette # None => palette.pic = shown

(* Only the newest picture you asked for can replace the one on screen (1.x: F-L1). *)
NewestWins == [][shown' # shown => shown' > shown /\ shown' = opens]_vars

(* A picture that cannot be read leaves the one on screen where it is. *)
FailureKeepsPicture == [][failed' # 0 /\ failed = 0 => shown' = shown]_vars

(* A failure you are told about is for the last picture you opened, not one you moved past. *)
FailureIsCurrent == failed # 0 => failed = opens

(* Stop touching it, and the palette for the picture and settings on screen arrives (1.x: F-C1). *)
SettlesWhenQuiet == <>[](shown # 0 => palette = [pic |-> shown, set |-> setv])

(* ---- Witnesses: each must be false, or the model never reaches what the rules are about ---- *)
NeverReplaced == ~(shown > 1)
NeverFailsOverAPicture == ~(failed # 0 /\ shown # 0)
NeverOld == ~(palette # None /\ palette.set # setv)
NeverLateDecode == ~(\E i \in decoding : i # opening)
====
