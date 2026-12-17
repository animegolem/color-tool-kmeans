#!/usr/bin/env node
// The acceptance gate for Color Tool's implicit state machines. See SKILL.md.
// Exit codes: 0 no new problem, 1 new violation, 2 a known finding no longer reproduces,
// 3 the model disagrees with the code, or a tool or harness error.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const option = (name, fallback) =>
  argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback;

const root = path.resolve(
  option('--root', process.env.COLOR_TOOL_ROOT ?? path.join(here, '..'))
);
const only = option('--only', null);
const MACHINES = [
  'colors',
  'values',
  'batch',
  'video',
  'library',
  'prefs',
  'worker',
  'scrubber',
  'native',
  'ingest',
  'strip',
  'seek',
];
if (only && !MACHINES.includes(only)) {
  process.stdout.write(
    `unknown --only ${only}. Use one of: ${MACHINES.join(', ')}\nGATE: ERROR\n`
  );
  process.exit(3);
}
const proveMutants = flag('--mutants');
const out = path.join(here, 'out');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const TLA_URL =
  'https://github.com/tlaplus/tlaplus/releases/download/v1.7.4/tla2tools.jar';
const TLA_SHA =
  '936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88';
const jar = path.join(here, 'tools', 'tla2tools.jar');

const { specs, checks } = JSON.parse(
  fs.readFileSync(path.join(here, 'checks.json'), 'utf8')
);
const baseline = JSON.parse(
  fs.readFileSync(path.join(here, 'baseline.json'), 'utf8')
);
const mutants = JSON.parse(
  fs.readFileSync(path.join(here, 'mutants.json'), 'utf8')
);

const problems = { violation: [], gone: [], error: [] };
const report = { root, model: [], code: [], mutants: [] };
const say = (line = '') => process.stdout.write(`${line}\n`);

function sha256(file) {
  return createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function ensureJar() {
  if (!fs.existsSync(jar)) {
    say(`fetching TLC from ${TLA_URL}`);
    execFileSync('curl', ['-sSL', '-o', jar, TLA_URL]);
  }
  const actual = sha256(jar);
  if (actual !== TLA_SHA)
    throw new Error(
      `tla2tools.jar sha256 ${actual} is not the pinned ${TLA_SHA}`
    );
}

function findJava() {
  const candidates = [
    process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin', 'java'),
    '/opt/homebrew/opt/openjdk@21/bin/java',
    '/opt/homebrew/opt/openjdk/bin/java',
    'java',
  ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      execFileSync(candidate, ['-version'], { stdio: 'ignore' });
      return candidate;
    } catch {
      // try the next one; /usr/bin/java on macOS is a stub that exits non-zero
    }
  }
  throw new Error(
    'no working Java found. Install one (brew install openjdk@21) or set JAVA_HOME.'
  );
}

function run(cmd, args, options = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      ...options,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => {
      stdout += d;
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.on('error', (error) =>
      resolve({ code: -1, stdout, stderr: String(error) })
    );
  });
}

async function tlc(java, check, variant) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tlc-'));
  fs.copyFileSync(
    path.join(here, 'specs', `${check.spec}.tla`),
    path.join(dir, `${check.spec}.tla`)
  );
  const cfg = [
    'SPECIFICATION Spec',
    'CONSTANTS',
    ...specs[check.spec].constants,
    `Variant = "${variant}"`,
    `INVARIANT ${check.invariant}`,
    'CHECK_DEADLOCK FALSE',
    '',
  ];
  fs.writeFileSync(path.join(dir, `${check.spec}.cfg`), cfg.join('\n'));
  const res = await run(
    java,
    [
      '-XX:+UseParallelGC',
      '-Xss8m',
      `-Djava.io.tmpdir=${dir}`,
      '-cp',
      jar,
      'tlc2.TLC',
      '-workers',
      '2',
      '-nowarning',
      '-metadir',
      path.join(dir, 'm'),
      `${check.spec}.tla`,
    ],
    { cwd: dir }
  );
  fs.rmSync(dir, { recursive: true, force: true });
  const text = res.stdout + res.stderr;
  const states = text.match(/([\d,]+) distinct states found/)?.[1] ?? '?';
  if (text.includes(`Invariant ${check.invariant} is violated`)) {
    const trace = text.slice(
      text.indexOf('Error: The behavior up to this point is:')
    );
    return { outcome: 'violated', states, trace };
  }
  if (text.includes('Model checking completed. No error has been found'))
    return { outcome: 'held', states };
  return { outcome: 'tool-error', states, trace: text };
}

function actionsOf(trace) {
  return [...trace.matchAll(/State \d+: <([A-Za-z]+)/g)].map((m) => m[1]);
}

async function pool(items, size, worker) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < items.length) {
        const i = next++;
        results[i] = await worker(items[i], i);
      }
    })
  );
  return results;
}

async function modelLeg() {
  const java = findJava();
  const version =
    execFileSync(java, ['-version'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }) || '';
  void version;
  const specOf = {
    colors: 'ColorsAnalysis',
    values: 'ValuesAnalysis',
    batch: 'BatchAnalysis',
    video: 'VideoDecode',
    library: 'Library',
    prefs: 'Prefs',
    worker: '',
    scrubber: 'ValuesVideo',
    native: '',
    ingest: 'PasteIngest',
    strip: 'VideoStrip',
    seek: '',
  };
  const picked = checks.filter((c) => !only || c.spec === specOf[only]);
  say(
    `\nModel leg: TLC 1.7.4, ${picked.length} rules, each checked on its own`
  );
  await pool(picked, 3, async (check) => {
    const name = `${check.spec}.${check.invariant}`;
    const asis = await tlc(java, check, 'asis');
    const row = {
      name,
      expect: check.expect,
      finding: check.finding ?? null,
      states: asis.states,
      outcome: asis.outcome,
    };
    report.model.push(row);
    if (asis.outcome === 'tool-error') {
      problems.error.push(
        `${name}: TLC did not finish. ${asis.trace.slice(0, 600)}`
      );
      return;
    }
    if (asis.trace)
      fs.writeFileSync(path.join(out, `${name}.trace.txt`), asis.trace);
    if (check.expect === 'hold') {
      if (asis.outcome === 'violated')
        problems.violation.push(
          `${name}: rule broke. Steps: ${actionsOf(asis.trace).join(' > ')}. Full trace: out/${name}.trace.txt`
        );
      say(
        `  ${asis.outcome === 'held' ? 'hold ' : 'BREAK'} ${name} (${asis.states} states)`
      );
    } else {
      row.actions = asis.trace ? actionsOf(asis.trace) : [];
      if (asis.outcome === 'held')
        problems.gone.push(
          `${name}: finding ${check.finding} no longer reproduces in the model`
        );
      say(
        `  ${asis.outcome === 'violated' ? 'known' : 'GONE '} ${name} [${check.finding}] (${asis.states} states) ${row.actions.join(' > ')}`
      );
    }
    if (proveMutants) {
      const fixed = await tlc(java, check, 'fixed');
      if (fixed.outcome !== 'held')
        problems.error.push(
          `${name}: rule does not hold under the proposed fix. Model is wrong or the fix is. ${fixed.outcome}: ${actionsOf(fixed.trace ?? '').join(' > ')}`
        );
      if (check.mutant) {
        const broken = await tlc(java, check, check.mutant);
        if (broken.outcome !== 'violated')
          problems.error.push(
            `${name}: never seen to fail. Variant ${check.mutant} gave ${broken.outcome}`
          );
        report.mutants.push({
          name,
          variant: check.mutant,
          outcome: broken.outcome,
        });
      }
      report.mutants.push({ name, variant: 'fixed', outcome: fixed.outcome });
    }
  });
}

function linkModules(target) {
  const link = path.join(here, 'harness', 'node_modules');
  fs.rmSync(link, { recursive: true, force: true });
  fs.symlinkSync(target, link);
  const deps = path.join(here, 'harness', '.deps', 'node_modules', 'happy-dom');
  if (!fs.existsSync(deps)) {
    execFileSync('npm', ['ci', '--no-audit', '--no-fund', '--silent'], {
      cwd: path.join(here, 'harness', '.deps'),
    });
  }
}

async function vitest(checkoutRoot, filter = []) {
  const app = path.join(checkoutRoot, 'tauri-app');
  const json = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'gate-')),
    'r.json'
  );
  const res = await run(
    path.join(app, 'node_modules', '.bin', 'vitest'),
    [
      'run',
      '--config',
      path.join(here, 'harness', 'vitest.config.mjs'),
      '--reporter=json',
      `--outputFile=${json}`,
      ...filter,
    ],
    { cwd: app, env: { ...process.env, COLOR_TOOL_ROOT: checkoutRoot } }
  );
  let parsed = null;
  try {
    parsed = JSON.parse(fs.readFileSync(json, 'utf8'));
  } catch {
    /* reported below */
  }
  const observed = Object.fromEntries(
    [...res.stderr.matchAll(/GATE-OBSERVED (\S+): (.*)/g)].map((m) => [
      m[1],
      m[2],
    ])
  );
  return { res, parsed, observed };
}

function cases(parsed) {
  return (parsed?.testResults ?? []).flatMap((f) =>
    f.assertionResults.map((a) => ({
      id: a.title.match(/^\[([^\]]+)\]/)?.[1] ?? null,
      file: path.basename(f.name),
      kind: a.title.includes('finding:') ? 'finding' : 'hold',
      title: a.title,
      status: a.status,
      message: (a.failureMessages ?? []).join('\n'),
    }))
  );
}

async function codeLeg() {
  say(`\nCode leg: real modules and real Svelte effects at ${root}`);
  const app = path.join(root, 'tauri-app');
  if (!fs.existsSync(path.join(app, 'node_modules'))) {
    throw new Error(`${app}/node_modules is missing. Run npm ci there first.`);
  }
  linkModules(path.join(app, 'node_modules'));
  const { res, parsed, observed } = await vitest(
    root,
    only ? [`${only}.spec`] : []
  );
  if (!parsed) {
    problems.error.push(
      `vitest produced no report: ${res.stderr.slice(0, 800)}`
    );
    return;
  }
  // Fail closed: a spec file that cannot load has no assertions, so its checks would vanish silently.
  for (const file of parsed.testResults ?? []) {
    if (file.status === 'failed' && !(file.assertionResults ?? []).length) {
      problems.error.push(
        `${path.basename(file.name)} did not load: ${(file.message ?? '').split('\n')[0]}`
      );
    }
  }
  if (!cases(parsed).length)
    problems.error.push('the code leg ran no checks at all');
  const seen = new Set();
  // A crash can leave a view subscribed, so a neighbour's "gone" in the same file cannot be trusted.
  const crashed = new Set(
    cases(parsed)
      .filter(
        (c) => c.status === 'failed' && !c.message.includes('FINDING-GONE')
      )
      .map((c) => c.file)
  );
  for (const c of cases(parsed)) {
    if (c.id) seen.add(c.id);
    report.code.push({
      id: c.id,
      kind: c.kind,
      status: c.status,
      observed: observed[c.id] ?? null,
    });
    if (c.kind === 'hold') {
      if (c.status !== 'passed')
        problems.violation.push(
          `${c.id}: ${c.title}\n     ${c.message.split('\n')[0]}`
        );
      say(
        `  ${c.status === 'passed' ? 'hold ' : 'BREAK'} ${c.title.replace(/^\[[^\]]+\] holds: /, `${c.id}  `)}`
      );
      continue;
    }
    if (!baseline.findings[c.id])
      problems.violation.push(
        `${c.id}: replay exists but the finding is not in baseline.json`
      );
    if (c.status === 'passed') {
      say(`  known ${c.id}  ${observed[c.id] ?? ''}`);
    } else if (c.message.includes('FINDING-GONE') && crashed.has(c.file)) {
      problems.error.push(
        `${c.id}: reported gone, but another check in ${c.file} failed in the same run, so this may be contamination. Rerun it alone.`
      );
      say(`  SUSPECT ${c.id}`);
    } else if (c.message.includes('FINDING-GONE')) {
      problems.gone.push(
        `${c.id}: ${baseline.findings[c.id]?.title ?? ''}. The code now behaves correctly`
      );
      say(`  GONE  ${c.id}`);
    } else {
      problems.error.push(
        `${c.id}: replay failed to run: ${c.message.split('\n')[0]}`
      );
      say(`  ERROR ${c.id}`);
    }
  }
  if (!only) {
    for (const id of Object.keys(baseline.findings)) {
      if (!seen.has(id) && !id.startsWith('F-N'))
        problems.error.push(`${id}: listed in baseline.json but has no replay`);
    }
    for (const id of mutants
      .filter((m) => m.spec !== 'native')
      .map((m) => m.target)) {
      if (!seen.has(id))
        problems.error.push(`${id}: expected check did not run`);
    }
    for (const c of checks.filter((x) => x.expect === 'finding')) {
      const code = report.code.find((r) => r.id === c.finding);
      const model = report.model.find(
        (r) => r.name === `${c.spec}.${c.invariant}`
      );
      if (code?.status === 'passed' && model?.outcome === 'held')
        problems.error.push(
          `${c.finding}: the code still shows it but the model no longer does. Model is wrong.`
        );
      if (code && code.status !== 'passed' && model?.outcome === 'violated')
        problems.error.push(
          `${c.finding}: TLC still finds a path the code no longer follows. Update the model at ${c.spec}.${c.invariant} to match the fix.`
        );
    }
  }
}

// Native leg: the real Rust function, cut from the checkout at run time, compiled with harness/native tests.
function extractRustFn(source, name) {
  const start = source.indexOf(`fn ${name}(`);
  if (start < 0) throw new Error(`fn ${name} not found`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`fn ${name} has no end`);
}

async function runNative(checkoutRoot) {
  const ffmpeg = fs.readFileSync(
    path.join(checkoutRoot, 'tauri-app', 'src-tauri', 'src', 'ffmpeg.rs'),
    'utf8'
  );
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-native-'));
  const tests = fs.readFileSync(
    path.join(here, 'harness', 'native', 'prune_tests.rs'),
    'utf8'
  );
  const unit = [
    '#![allow(dead_code)]',
    'use std::fs;',
    'use std::path::{Path, PathBuf};',
    extractRustFn(ffmpeg, 'prune_sibling_pngs'),
    tests,
  ].join('\n');
  fs.writeFileSync(path.join(dir, 'prune.rs'), unit);
  const built = await run(
    'rustc',
    [
      '--edition',
      '2021',
      '--test',
      '-o',
      path.join(dir, 'prune'),
      path.join(dir, 'prune.rs'),
    ],
    { cwd: dir }
  );
  if (built.code !== 0) {
    fs.rmSync(dir, { recursive: true, force: true });
    return {
      error: `the native test did not compile: ${built.stderr.split('\n').slice(0, 6).join(' ')}`,
    };
  }
  const ran = await run(
    path.join(dir, 'prune'),
    ['--test-threads', '1', '--nocapture'],
    { cwd: dir }
  );
  fs.rmSync(dir, { recursive: true, force: true });
  const text = ran.stdout + ran.stderr;
  const results = [
    ...text.matchAll(/^test gate::([fh])_n(\d+)_\w+ \.\.\. (ok|FAILED)$/gm),
  ].map((m) => ({
    id: `${m[1].toUpperCase()}-N${m[2]}`,
    kind: m[1] === 'f' ? 'finding' : 'hold',
    status: m[3] === 'ok' ? 'passed' : 'failed',
  }));
  const observed = Object.fromEntries(
    [...text.matchAll(/GATE-OBSERVED (\S+): (.*)/g)].map((m) => [m[1], m[2]])
  );
  const gone = new Set(
    [...text.matchAll(/FINDING-GONE (\S+):/g)].map((m) => m[1])
  );
  return { results, observed, gone };
}

async function nativeLeg() {
  say(
    '\nNative leg: prune_sibling_pngs, cut from the checkout and compiled with rustc'
  );
  const out = await runNative(root);
  if (out.error) {
    problems.error.push(out.error);
    return;
  }
  if (!out.results.length) {
    problems.error.push('the native leg ran no checks');
    return;
  }
  for (const r of out.results) {
    report.code.push({
      id: r.id,
      kind: r.kind,
      status: r.status,
      observed: out.observed[r.id] ?? null,
    });
    if (r.kind === 'hold') {
      if (r.status !== 'passed')
        problems.violation.push(`${r.id}: native rule broke`);
      say(`  ${r.status === 'passed' ? 'hold ' : 'BREAK'} ${r.id}`);
    } else if (r.status === 'passed') {
      say(`  known ${r.id}  ${out.observed[r.id] ?? ''}`);
    } else if (out.gone.has(r.id)) {
      problems.gone.push(
        `${r.id}: ${baseline.findings[r.id]?.title ?? ''}. The code now behaves correctly`
      );
      say(`  GONE  ${r.id}`);
    } else {
      problems.error.push(`${r.id}: native replay failed to run`);
    }
  }
}

async function mutantLeg() {
  say(
    '\nCan every code check fail? Each one against a broken copy of the code it guards'
  );
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'gate-mutants-'));
  const app = path.join(copy, 'tauri-app');
  fs.mkdirSync(app, { recursive: true });
  fs.cpSync(path.join(root, 'tauri-app', 'src'), path.join(app, 'src'), {
    recursive: true,
  });
  fs.mkdirSync(path.join(app, 'src-tauri'), { recursive: true });
  fs.cpSync(
    path.join(root, 'tauri-app', 'src-tauri', 'src'),
    path.join(app, 'src-tauri', 'src'),
    { recursive: true }
  );
  for (const f of ['package.json']) {
    if (fs.existsSync(path.join(root, 'tauri-app', f)))
      fs.copyFileSync(path.join(root, 'tauri-app', f), path.join(app, f));
  }
  fs.symlinkSync(
    path.join(root, 'tauri-app', 'node_modules'),
    path.join(app, 'node_modules')
  );
  try {
    for (const mutant of mutants.filter((m) => !only || m.spec === only)) {
      const originals = new Map();
      let stale = null;
      for (const edit of mutant.edits) {
        const file = path.join(app, edit.file);
        const text = originals.get(file) ?? fs.readFileSync(file, 'utf8');
        if (!originals.has(file)) originals.set(file, text);
        const current = fs.readFileSync(file, 'utf8');
        if (current.split(edit.find).length !== 2) {
          stale = edit.file;
          break;
        }
        fs.writeFileSync(
          file,
          current.replace(edit.find, () => edit.replace)
        );
      }
      let verdict;
      if (stale) {
        verdict = 'stale';
        problems.error.push(
          `${mutant.target}: its broken variant no longer applies to ${stale}. Rewrite the edit in mutants.json`
        );
      } else {
        const hit =
          mutant.spec === 'native'
            ? (await runNative(copy)).results?.find(
                (c) => c.id === mutant.target
              )
            : cases((await vitest(copy, [`${mutant.spec}.spec`])).parsed).find(
                (c) => c.id === mutant.target
              );
        verdict =
          hit?.status === 'failed'
            ? 'caught'
            : hit
              ? 'MISSED'
              : 'no-such-check';
        if (verdict !== 'caught')
          problems.error.push(
            `${mutant.target}: the check did not fail on broken code (${verdict})`
          );
      }
      report.mutants.push({
        name: mutant.target,
        variant: 'real-code',
        outcome: verdict,
      });
      say(`  ${verdict.padEnd(7)} ${mutant.target}`);
      for (const [file, text] of originals) fs.writeFileSync(file, text);
    }
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
}

function drift() {
  const skill = fs.readFileSync(path.join(here, 'SKILL.md'), 'utf8');
  const match = skill.match(/```json coverage\n([\s\S]*?)```/);
  if (!match) {
    problems.error.push('SKILL.md has no coverage block');
    return;
  }
  const coverage = JSON.parse(match[1]);
  try {
    const head = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], {
      encoding: 'utf8',
    }).trim();
    const changed = execFileSync(
      'git',
      [
        '-C',
        root,
        'diff',
        '--name-only',
        coverage.syncCommit,
        '--',
        ...coverage.files,
      ],
      { encoding: 'utf8' }
    ).trim();
    say(
      `\nCoverage: sync ${coverage.syncCommit.slice(0, 7)}, checked at ${head.slice(0, 7)}`
    );
    if (changed) {
      say(
        '  These covered files changed since the sync commit. Reconcile before moving it:'
      );
      changed.split('\n').forEach((f) => say(`    ${f}`));
    } else {
      say('  No covered file changed since the sync commit.');
    }
  } catch (error) {
    say(
      `\nCoverage: could not compare with the sync commit at ${root} (${String(error).split('\n')[0]})`
    );
  }
}

async function main() {
  try {
    ensureJar();
    if (only !== 'native') {
      await modelLeg();
      await codeLeg();
    }
    if (!only || only === 'native') await nativeLeg();
    if (proveMutants) await mutantLeg();
    if (!only) drift();
  } catch (error) {
    problems.error.push(String(error.message ?? error));
  }
  fs.writeFileSync(
    path.join(out, 'latest.json'),
    JSON.stringify({ ...report, problems }, null, 2)
  );
  say('\n================ verdict ================');
  const section = (label, items) => {
    if (items.length) {
      say(`\n${label} (${items.length})`);
      items.forEach((i) => say(`  - ${i}`));
    }
  };
  section('NEW VIOLATION: a rule that held has broken', problems.violation);
  section(
    'KNOWN FINDING GONE: update baseline.json and promote the rule',
    problems.gone
  );
  section(
    'MODEL, TOOL OR HARNESS ERROR: the result cannot be trusted',
    problems.error
  );
  const known = Object.keys(baseline.findings).length;
  if (problems.violation.length) {
    say('\nGATE: FAIL');
    process.exit(1);
  }
  if (problems.error.length) {
    say('\nGATE: ERROR');
    process.exit(3);
  }
  if (problems.gone.length) {
    say('\nGATE: BASELINE OUT OF DATE');
    process.exit(2);
  }
  // The pass line says what it covers, so "PASS" is not read as more than that (Genga, 2026-11-09).
  const covers =
    'Covers: TLC-bounded models; the real TypeScript and Svelte on happy-dom, native calls mocked; one Rust function. Not WebKit, real media or FFmpeg.';
  // Count, never "every": a hold with no broken variant on this tree is named, not hidden.
  const holdIds = [
    ...new Set(report.code.filter((c) => c.kind === 'hold').map((c) => c.id)),
  ];
  const unbroken = holdIds.filter(
    (id) =>
      !report.mutants.some(
        (m) =>
          m.variant === 'real-code' && m.name === id && m.outcome === 'caught'
      )
  );
  const modelHolds = report.mutants.filter(
    (m) => !['fixed', 'real-code'].includes(m.variant)
  );
  const mutants = proveMutants
    ? `Seen to fail on a broken copy: ${holdIds.length - unbroken.length} of ${holdIds.length} code holds` +
      (unbroken.length ? ` (none for ${unbroken.join(', ')})` : '') +
      `, ${modelHolds.filter((m) => m.outcome === 'violated').length} of ${modelHolds.length} model holds.`
    : 'Mutants not run (--mutants).';
  if (only)
    say(
      `\nGATE: PASS for ${only} only. Not a gate verdict: run without --only.\n${covers}\n${mutants}`
    );
  else
    say(
      `\nGATE: PASS, with ${known} known findings still reproducing\n${covers}\n${mutants}`
    );
}

await main();
