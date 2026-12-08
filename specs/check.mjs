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

function tlc(variant, seats, leave, invariants, properties) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jobrunner-'));
  fs.copyFileSync(
    path.join(here, 'JobRunner.tla'),
    path.join(dir, 'JobRunner.tla')
  );
  const cfg = [
    'SPECIFICATION Spec',
    `CONSTANTS Seats = ${seats} MaxAsks = 4 MaxMoves = 2 Leave = "${leave}" Variant = "${variant}"`,
    ...invariants.map((i) => `INVARIANT ${i}`),
    ...properties.map((p) => `PROPERTY ${p}`),
    'CHECK_DEADLOCK FALSE',
  ];
  fs.writeFileSync(path.join(dir, 'JobRunner.cfg'), cfg.join('\n'));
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
      'JobRunner.tla',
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

let bad = 0;
const line = (ok, text) => {
  if (!ok) bad += 1;
  console.log(`${ok ? '  ok  ' : '  BAD '} ${text}`);
};
const tail = (r) => r.text ?? r.steps?.join(' > ') ?? '';
console.log('The design');
for (const leave of ['pause', 'carryOn']) {
  for (const seats of [1, 2]) {
    const r = tlc('design', seats, leave, INVARIANTS, PROPERTIES);
    line(
      r.outcome === 'holds',
      `leaving a page: ${leave}, ${seats} at once, ${r.states} states, all ${INVARIANTS.length + PROPERTIES.length} rules: ${r.outcome} ${tail(r)}`
    );
  }
}
console.log('Can each rule fail? One planted fault at a time, 2 at once');
for (const [fault, [rule, leave]] of Object.entries(FAULTS)) {
  const isProperty = PROPERTIES.includes(rule);
  const r = tlc(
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
  const r = tlc('design', 2, leave, [witness], []);
  line(
    r.outcome === 'breaks',
    `${witness} is false, as it should be: ${tail(r) || r.outcome}`
  );
}
const planted = new Set(Object.values(FAULTS).map(([rule]) => rule));
const uncovered = [...INVARIANTS, ...PROPERTIES].filter(
  (rule) => !planted.has(rule)
);
if (uncovered.length) bad += 1;
console.log(
  uncovered.length
    ? `No planted fault yet for: ${uncovered.join(', ')}`
    : 'Every rule has a planted fault.'
);
console.log(
  bad
    ? `\nFAIL (${bad})`
    : '\nPASS, about the model only, within these bounds: 3 studies, 2 pages, 4 asks, 2 moves, 1 or 2 jobs at once.'
);
process.exit(bad ? 1 : 0);
