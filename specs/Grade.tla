---- MODULE Grade ----
(* Color Tool 2.0: moving colour on the Grade page, for the picture on screen. Slice 2: one picture at a time.

   A grade is a list of moves made on a fixed set of centres, the palette colours it started from. It carries those
   centres, so a later palette (new settings on Colors) cannot scramble it. A grade with no moves yet follows the
   newest palette.

   Saved versions are numbered 1, 2, 3 ... and never change. You work on one grade at a time. Choosing another
   version while your work has unsaved moves saves it first, so work is never lost by choosing. Reset is the one way
   to discard on purpose. A new picture starts again: grades belong to the picture they were made on.

   Moves and palettes are abstract here: a move is a number, a palette is its version. One action is one event. *)
EXTENDS Naturals, Sequences, FiniteSets

CONSTANTS MaxPictures, MaxPalettes, MaxMoves, MaxChoices, Variant

Original(p, b) == [pic |-> p, base |-> b, moves |-> <<>>]

VARIABLES pic,      \* the picture on screen
          palv,     \* the newest palette for it, 0 before the first arrives
          work,     \* the grade on screen: [pic, base, moves]. base is the palette it was made on, 0 for none
          versions, \* the saved grades, in order: version n is versions[n]
          current,  \* the version the work started from, 0 for the original
          discard,  \* TRUE only on a step that throws work away on purpose (Reset, a new picture)
          pictures, palettes, made, choices
vars == <<pic, palv, work, versions, current, discard, pictures, palettes, made, choices>>

Range(s) == {s[i] : i \in DOMAIN s}
Start == IF current = 0 THEN Original(pic, work.base) ELSE versions[current]
Dirty == work # Start
Prefix(a, b) == Len(a) <= Len(b) /\ SubSeq(b, 1, Len(a)) = a

Init == /\ pic = 1 /\ palv = 0 /\ work = Original(1, 0) /\ versions = <<>> /\ current = 0 /\ discard = FALSE
        /\ pictures = 1 /\ palettes = 0 /\ made = 0 /\ choices = 0

(* A palette arrives for the picture: the first one, or one for new settings. Unmoved work follows it. *)
Palette == /\ palettes < MaxPalettes
           /\ palettes' = palettes + 1 /\ palv' = palv + 1
           /\ work' = IF (work.moves = <<>> /\ current = 0) \/ Variant = "rebaseMoved"
                      THEN [work EXCEPT !.base = palv + 1] ELSE work
           /\ discard' = FALSE
           /\ UNCHANGED <<pic, versions, current, pictures, made, choices>>

(* You drag a colour. A drag is one move, however long. There must be centres to drag. *)
Move == /\ made < MaxMoves /\ (work.base # 0 \/ Variant = "moveBlind")
        /\ made' = made + 1
        /\ work' = [work EXCEPT !.moves = Append(@, made + 1)]
        /\ discard' = FALSE
        /\ UNCHANGED <<pic, palv, versions, current, pictures, palettes, choices>>

(* You press Save. The work becomes the next number, and stays what it is. *)
Save == /\ Dirty
        /\ IF Variant = "overwrite" /\ current # 0
           THEN versions' = [versions EXCEPT ![current] = work] /\ UNCHANGED current
           ELSE versions' = Append(versions, work) /\ current' = Len(versions) + 1
        /\ discard' = FALSE
        /\ UNCHANGED <<pic, palv, work, pictures, palettes, made, choices>>

(* You choose the original or a saved version. Unsaved work is saved first. *)
Choose(n) ==
  /\ choices < MaxChoices /\ choices' = choices + 1
  /\ LET kept == IF Dirty /\ Variant # "dropUnsaved" THEN Append(versions, work) ELSE versions
     IN /\ versions' = kept
        /\ current' = n
        /\ work' = IF n = 0 THEN Original(pic, palv) ELSE kept[n]
  /\ discard' = FALSE
  /\ UNCHANGED <<pic, palv, pictures, palettes, made>>

(* You press Reset: back to the original, on the newest palette. The one deliberate discard. *)
Reset == /\ work # Original(pic, palv)
         /\ work' = Original(pic, palv) /\ current' = 0
         /\ discard' = TRUE
         /\ UNCHANGED <<pic, palv, versions, pictures, palettes, made, choices>>

(* A new picture goes on screen (Source.tla). Its grades start again. *)
NewPicture == /\ pictures < MaxPictures
              /\ pictures' = pictures + 1 /\ pic' = pic + 1 /\ palv' = 0
              /\ IF Variant = "keepGrades" THEN UNCHANGED <<work, versions, current>>
                 ELSE work' = Original(pic + 1, 0) /\ versions' = <<>> /\ current' = 0
              /\ discard' = TRUE
              /\ UNCHANGED <<palettes, made, choices>>

Next == Palette \/ Move \/ Save \/ Reset \/ NewPicture \/ \E n \in 0..Len(versions) : Choose(n)
Spec == Init /\ [][Next]_vars

(* ---- The rules ---- *)

(* The grade on screen, and every saved one, was made on the picture on screen. *)
GradeIsThisPicture == work.pic = pic /\ \A v \in Range(versions) : v.pic = pic

(* A move needs centres: you can only move a colour the palette has found. *)
MovesHaveCentres == work.moves # <<>> => work.base # 0

(* A saved version never changes, and its number is never used for another. *)
SavedNeverChange == [][pic' = pic => /\ Len(versions') >= Len(versions)
                                     /\ \A i \in 1..Len(versions) : versions'[i] = versions[i]]_vars

(* Work is never lost by choosing: unsaved moves are still on screen, or carried on, or saved. *)
NoWorkLost == [][(Dirty /\ ~discard') => \/ work' = work
                                         \/ work'.base = work.base /\ Prefix(work.moves, work'.moves)
                                         \/ work \in Range(versions')]_vars

(* Once you have moved colours, a new palette does not move them under you. *)
MovedStaysPut == [][(pic' = pic /\ work.moves # <<>> /\ Prefix(work.moves, work'.moves)) => work'.base = work.base]_vars

(* ---- Witnesses: each must be false, or the model never reaches what the rules are about ---- *)
NeverSavedFirst == ~(Len(versions) >= 2 /\ \E i \in 1..Len(versions) : versions[i].moves # <<>> /\ current # i)
NeverFollows == ~(work.base > 1 /\ work.moves = <<>>)
NeverBackToSaved == ~(current > 0 /\ ~Dirty /\ Len(versions) >= 2)
====
