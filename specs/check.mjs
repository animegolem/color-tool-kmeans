#!/usr/bin/env node
// Checks the 2.0 design models: every rule holds, every rule breaks under its planted fault, and the states the rules
// talk about are really reached. Run: node specs/check.mjs   Exit 0 only when all of that is true.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const jar = path.join(here, '..', 'gate', 'tools', 'tla2tools.jar');
const URL =
  'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar';
const SHA = '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88';
if (!fs.existsSync(jar)) execFileSync('curl', ['-fsSL', '-o', jar, URL]);
if (createHash('sha256').update(fs.readFileSync(jar)).digest('hex') !== SHA)
  throw new Error('tla2tools.jar is not the pinned build');
const java = ['/opt/homebrew/opt/openjdk@21/bin/java', 'java'].find(
  (j) => spawnSync(j, ['-version']).status === 0
);
if (!java) throw new Error('no working Java (brew install openjdk@21)');

const INVARIANTS = [
  'WorkIsBounded',
  'NoStaleWork',
  'NoDoubleWork',
  'OnScreenFirst',
  'NothingForgotten',
];
const PROPERTIES = ['OnlyWantedArrives', 'OneMoreTry', 'SettlesWhenQuiet'];
// planted fault: [the rule that must break, the leaving policy it is planted under]
const FAULTS = {
  noLimit: ['WorkIsBounded', 'carryOn'],
  neverStop: ['NoStaleWork', 'pause'],
  startBlind: ['NoDoubleWork', 'pause'],
  ignorePage: ['OnScreenFirst', 'carryOn'],
  neverPreempt: ['OnScreenFirst', 'carryOn'],
  forgetOnStop: ['NothingForgotten', 'pause'],
  forgetOnReturn: ['NothingForgotten', 'pause'],
  showAnything: ['OnlyWantedArrives', 'pause'],
  giveUpAtOnce: ['OneMoreTry', 'pause'],
  retryForever: ['SettlesWhenQuiet', 'pause'],
};
const WITNESSES = {
  NeverFull: 'pause',
  NeverPreempts: 'carryOn',
  NeverLate: 'pause',
  NeverRecovers: 'pause',
  NeverPaused: 'pause',
};

function tlc(module, constants, invariants, properties) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'spec-'));
  for (const f of fs.readdirSync(here).filter((f) => f.endsWith('.tla')))
    fs.copyFileSync(path.join(here, f), path.join(dir, f));
  const cfg = [
    'SPECIFICATION Spec',
    `CONSTANTS ${constants}`,
    ...invariants.map((i) => `INVARIANT ${i}`),
    ...properties.map((p) => `PROPERTY ${p}`),
    'CHECK_DEADLOCK FALSE',
  ];
  fs.writeFileSync(path.join(dir, `${module}.cfg`), cfg.join('\n'));
  const r = spawnSync(
    java,
    [
      '-XX:+UseParallelGC',
      `-Djava.io.tmpdir=${dir}`,
      '-cp',
      jar,
      'tlc2.TLC',
      '-workers',
      'auto',
      '-nowarning',
      `${module}.tla`,
    ],
    { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28, timeout: 900_000 }
  );
  fs.rmSync(dir, { recursive: true, force: true });
  const text = r.stdout;
  const steps = [...text.matchAll(/^State \d+: <(\w+)/gm)].map((m) => m[1]);
  // TLC also prints running totals, so take the last one.
  const states =
    [...text.matchAll(/([\d,]+) distinct states found/g)].at(-1)?.[1] ?? '?';
  if (/No error has been found/.test(text)) return { outcome: 'holds', states };
  if (/is violated|was violated|were violated/.test(text))
    return { outcome: 'breaks', states, steps };
  return {
    outcome: 'error',
    states,
    text: text
      .split('\n')
      .filter((l) => /rror|ttempt|line \d/.test(l))
      .slice(0, 6)
      .join('\n'),
  };
}

const runner = (variant, seats, leave, invariants, properties) =>
  tlc(
    'JobRunner',
    `Seats = ${seats} MaxAsks = 4 MaxMoves = 2 Leave = "${leave}" Variant = "${variant}"`,
    invariants,
    properties
  );

let bad = 0;
const line = (ok, text) => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok  ' : '  BAD '} ${text}`);
};
const tail = (r) => r.text ?? r.steps?.join(' > ') ?? '';
console.log('Job Runner: the design');
for (const leave of ['pause', 'carryOn']) {
  for (const seats of [1, 2]) {
    const r = runner('design', seats, leave, INVARIANTS, PROPERTIES);
    line(
      r.outcome === 'holds',
      `leaving a page: ${leave}, ${seats} at once, ${r.states} states, all ${INVARIANTS.length + PROPERTIES.length} rules: ${r.outcome} ${tail(r)}`
    );
  }
}
console.log('Can each rule fail? One planted fault at a time, 2 at once');
for (const [fault, [rule, leave]] of Object.entries(FAULTS)) {
  const isProperty = PROPERTIES.includes(rule);
  const r = runner(
    fault,
    2,
    leave,
    isProperty ? [] : [rule],
    isProperty ? [rule] : []
  );
  line(
    r.outcome === 'breaks',
    `${rule} under ${fault}: ${r.outcome} ${tail(r)}`
  );
}
console.log('Does the model reach the situations the rules are about?');
for (const [witness, leave] of Object.entries(WITNESSES)) {
  const r = runner('design', 2, leave, [witness], []);
  line(
    r.outcome === 'breaks',
    `${witness} is false, as it should be: ${tail(r) || r.outcome}`
  );
}
const covered = (faults, rules) => {
  const planted = new Set(
    Object.values(faults).map((f) => (Array.isArray(f) ? f[0] : f))
  );
  const uncovered = rules.filter((rule) => !planted.has(rule));
  line(
    uncovered.length === 0,
    uncovered.length
      ? `no planted fault yet for: ${uncovered.join(', ')}`
      : 'every rule has a planted fault'
  );
};
covered(FAULTS, [...INVARIANTS, ...PROPERTIES]);

// Source.tla: which picture is on screen, and whether its palette belongs to it.
const S_INVARIANTS = ['PaletteIsThisPicture', 'FailureIsCurrent'];
const S_PROPERTIES = ['NewestWins', 'FailureKeepsPicture', 'SettlesWhenQuiet'];
const S_FAULTS = {
  keepOldPalette: 'PaletteIsThisPicture',
  showAnything: 'PaletteIsThisPicture',
  failLate: 'FailureIsCurrent',
  acceptLate: 'NewestWins',
  clearOnFail: 'FailureKeepsPicture',
  forgetSettings: 'SettlesWhenQuiet',
};
const S_WITNESSES = [
  'NeverReplaced',
  'NeverFailsOverAPicture',
  'NeverOld',
  'NeverLateDecode',
];
const source = (variant, invariants, properties) =>
  tlc(
    'Source',
    `MaxOpens = 3 MaxSettings = 2 Variant = "${variant}"`,
    invariants,
    properties
  );
console.log('Source: the design');
{
  const r = source('design', S_INVARIANTS, S_PROPERTIES);
  line(
    r.outcome === 'holds',
    `${r.states} states, all ${S_INVARIANTS.length + S_PROPERTIES.length} rules: ${r.outcome} ${tail(r)}`
  );
}
console.log('Source: can each rule fail?');
for (const [fault, rule] of Object.entries(S_FAULTS)) {
  const isProperty = S_PROPERTIES.includes(rule);
  const r = source(fault, isProperty ? [] : [rule], isProperty ? [rule] : []);
  line(
    r.outcome === 'breaks',
    `${rule} under ${fault}: ${r.outcome} ${tail(r)}`
  );
}
console.log('Source: does the model reach the situations the rules are about?');
for (const witness of S_WITNESSES) {
  const r = source('design', [witness], []);
  line(
    r.outcome === 'breaks',
    `${witness} is false, as it should be: ${tail(r) || r.outcome}`
  );
}
covered(S_FAULTS, [...S_INVARIANTS, ...S_PROPERTIES]);

// Grade.tla: moving colour on Grade, the working grade and its saved versions.
const G_INVARIANTS = ['GradeIsThisPicture', 'MovesHaveCentres'];
const G_PROPERTIES = ['SavedNeverChange', 'NoWorkLost', 'MovedStaysPut'];
const G_FAULTS = {
  keepGrades: 'GradeIsThisPicture',
  moveBlind: 'MovesHaveCentres',
  overwrite: 'SavedNeverChange',
  dropUnsaved: 'NoWorkLost',
  rebaseMoved: 'MovedStaysPut',
};
const G_WITNESSES = ['NeverSavedFirst', 'NeverFollows', 'NeverBackToSaved'];
const grade = (variant, invariants, properties) =>
  tlc(
    'Grade',
    `MaxPictures = 2 MaxPalettes = 2 MaxMoves = 3 MaxChoices = 3 Variant = "${variant}"`,
    invariants,
    properties
  );
console.log('Grade: the design');
{
  const r = grade('design', G_INVARIANTS, G_PROPERTIES);
  line(
    r.outcome === 'holds',
    `${r.states} states, all ${G_INVARIANTS.length + G_PROPERTIES.length} rules: ${r.outcome} ${tail(r)}`
  );
}
console.log('Grade: can each rule fail?');
for (const [fault, rule] of Object.entries(G_FAULTS)) {
  const isProperty = G_PROPERTIES.includes(rule);
  const r = grade(fault, isProperty ? [] : [rule], isProperty ? [rule] : []);
  line(
    r.outcome === 'breaks',
    `${rule} under ${fault}: ${r.outcome} ${tail(r)}`
  );
}
console.log('Grade: does the model reach the situations the rules are about?');
for (const witness of G_WITNESSES) {
  const r = grade('design', [witness], []);
  line(
    r.outcome === 'breaks',
    `${witness} is false, as it should be: ${tail(r) || r.outcome}`
  );
}
covered(G_FAULTS, [...G_INVARIANTS, ...G_PROPERTIES]);

console.log(
  bad
    ? `\nFAIL (${bad})`
    : '\nPASS, about the models only, within these bounds. Job Runner: 3 studies, 2 pages, 4 asks, 2 moves, 1 or 2 jobs at once. Source: 3 pictures opened, 2 setting changes. Grade: 2 pictures, 2 palettes, 3 moves, 3 choices.'
);
process.exit(bad ? 1 : 0);
