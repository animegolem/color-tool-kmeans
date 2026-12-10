---- MODULE StripChart ----
(* JobRunner, kept small enough to draw: only the Colors page has work, and you leave it only while the strip is
   wanted. For specs/chart/strip.svg. The checking is done on JobRunner itself, by check.mjs. *)
EXTENDS JobRunner
Small == /\ want["notan"] = 0
         /\ (moves > 0 => want["strip"] # 0 \/ asks = 0 \/ page = "colors")
====
