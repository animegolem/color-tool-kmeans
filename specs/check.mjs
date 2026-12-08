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
const PROPERTIES = ['OnlyWantedArrives', 'SettlesWhenQuiet'];
const FAULTS = {
  noLimit: 'WorkIsBounded',
  neverStop: 'NoStaleWork',
  startBlind: 'NoDoubleWork',
  ignorePage: 'OnScreenFirst',
  neverPreempt: 'OnScreenFirst',
  forgetOnStop: 'NothingForgotten',
  showAnything: 'OnlyWantedArrives',
  retryAlone: 'SettlesWhenQuiet',
};
const WITNESSES = ['NeverFull', 'NeverPreempts', 'NeverLate', 'NeverRecovers'];

function tlc(variant, seats, invariants, properties) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jobrunner-'));
  fs.copyFileSync(
    path.join(here, 'JobRunner.tla'),
    path.join(dir, 'JobRunner.tla')
  );
  const cfg = [
    'SPECIFICATION Spec',
    `CONSTANTS Seats = ${seats} MaxAsks = 4 MaxMoves = 2 Variant = "${variant}"`,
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
  const states = text.match(/([\d,]+) distinct states found/)?.[1] ?? '?';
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
console.log('The design');
for (const seats of [1, 2]) {
  const r = tlc('design', seats, INVARIANTS, PROPERTIES);
  line(
    r.outcome === 'holds',
    `${seats} at once: all ${INVARIANTS.length + PROPERTIES.length} rules, ${r.states} states: ${r.outcome} ${r.text ?? r.steps?.join(' > ') ?? ''}`
  );
}
console.log('Can each rule fail? One planted fault at a time, 2 at once');
for (const [fault, rule] of Object.entries(FAULTS)) {
  const isProperty = PROPERTIES.includes(rule);
  const r = tlc(fault, 2, isProperty ? [] : [rule], isProperty ? [rule] : []);
  line(
    r.outcome === 'breaks',
    `${rule} under ${fault}: ${r.outcome} ${r.text ?? r.steps?.join(' > ') ?? ''}`
  );
}
console.log('Does the model reach the situations the rules are about?');
for (const witness of WITNESSES) {
  const r = tlc('design', 2, [witness], []);
  line(
    r.outcome === 'breaks',
    `${witness} is false, as it should be: ${r.text ?? r.steps?.join(' > ') ?? r.outcome}`
  );
}
const uncovered = [...INVARIANTS, ...PROPERTIES].filter(
  (r) => !Object.values(FAULTS).includes(r)
);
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
