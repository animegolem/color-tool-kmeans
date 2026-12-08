#!/usr/bin/env python3
"""Write GRADIENT.json and MANIFEST.sha256 from the gate's own files and its last full run.

    python3 -I tools/label.py            # after ./verify --mutants exits 0

It reads checks.json, mutants.json, baseline.json and out/latest.json, and hashes the bytes it names, so no count or
digest in the label is typed by hand. It refuses to write when out/latest.json is not a clean full --mutants run.
Check the result with the house checker:
    python3 -I ~/agent-folder/skills-library/house/formal-verification/checks/gradient_check.py GRADIENT.json
"""
import hashlib, json, os, re, subprocess, sys

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ROOT = os.environ.get('COLOR_TOOL_ROOT', os.path.dirname(HERE))
J = lambda p: json.load(open(os.path.join(HERE, p)))


def digest(parts):
    """sha256 over (name, NUL, bytes, NUL) for each part, in the order given."""
    h = hashlib.sha256()
    for name, data in parts:
        h.update(name.encode() + b'\0' + data + b'\0')
    return 'sha256:' + h.hexdigest()


def files(*dirs, ext=None):
    out = []
    for d in dirs:
        for base, subdirs, names in os.walk(os.path.join(HERE, d)):
            subdirs[:] = sorted(x for x in subdirs if x not in ('node_modules', 'out'))
            for n in sorted(names):
                if ext is None or n.endswith(ext):
                    out.append(os.path.relpath(os.path.join(base, n), HERE))
    return out


def read(rel):
    return open(os.path.join(HERE, rel), 'rb').read()


checks, mutants, baseline, latest = J('checks.json')['checks'], J('mutants.json'), J('baseline.json'), J('out/latest.json')
skill = open(os.path.join(HERE, 'SKILL.md')).read()
coverage = json.loads(re.search(r'```json coverage\n(.*?)```', skill, re.S).group(1))
sync = coverage['syncCommit']

problems = latest['problems']
if any(problems[k] for k in problems):
    sys.exit('out/latest.json has problems; run ./verify --mutants to a clean pass first')
# verify.mjs records model mutants as {name: Spec.Rule, variant}, the fix as variant 'fixed', code mutants as 'real-code'.
model_mut = {m['name']: m['outcome'] for m in latest['mutants'] if m['variant'] not in ('fixed', 'real-code')}
fixed = [m for m in latest['mutants'] if m['variant'] == 'fixed']
code_mut = {m['name']: m for m in latest['mutants'] if m['variant'] == 'real-code'}
if len(fixed) != len(checks) or not code_mut:
    sys.exit('out/latest.json is not a full --mutants run (no --only)')

identity = digest((p, subprocess.run(['git', '-C', ROOT, 'show', f'{sync}:{p}'], capture_output=True, check=True).stdout)
                  for p in coverage['files'])
specs = files('specs', ext='.tla')
suite = ['verify', 'verify.mjs', 'checks.json', 'mutants.json', 'baseline.json'] + \
        [p for p in files('harness') if '/.deps/' not in p or p.endswith('package.json')]
spec_sha, suite_sha = digest((p, read(p)) for p in specs), digest((p, read(p)) for p in suite)
jar = hashlib.sha256(read('tools/tla2tools.jar')).hexdigest()

holds = [c for c in checks if c['expect'] == 'hold']
finds = [c for c in checks if c['expect'] == 'finding']
code = latest['code']
ts_holds = [r for r in code if r['kind'] == 'hold' and not r['id'].startswith('H-N')]
ts_finds = [r for r in code if r['kind'] == 'finding' and r['id'] != 'F-N1']
native = [r for r in code if r['id'].startswith(('H-N', 'F-N'))]
by_target = {m['target']: m for m in mutants}


def kill(mid, target):
    e = by_target[target]['edits'][0]
    return {'id': mid, 'kind': 'law-falsity',
            'witness': f"{target} fails on {e['file']} with `{e['find'].strip().splitlines()[0][:70]}` changed"}


def mutation(targets):
    caught = [t for t in targets if code_mut.get(t, {}).get('outcome') == 'caught']
    survivors = [{'id': f'M-{t}', 'class': 'blind-spot-declared',
                  'why': 'H-L4 cannot fail on main, where Colors has no FeedbackState; seen failing on the held IMP-208 tree'}
                 for t in targets if t == 'H-L4']
    return {'killed': len(caught), 'of': len(caught) + len(survivors),
            'kills': [kill(f'M-{t}', t) for t in caught], 'survivors': survivors}


ts_targets = sorted({r['id'] for r in ts_holds})
nat_targets = sorted({r['id'] for r in native if r['kind'] == 'hold'})
model_kills = [{'id': f"MV-{c['spec']}.{c['invariant']}", 'kind': 'law-falsity',
                'witness': f"TLC finds {c['spec']}.{c['invariant']} broken under Variant {c['mutant']}"}
               for c in holds if model_mut.get(f"{c['spec']}.{c['invariant']}") == 'violated']
pass_line = f"GATE: PASS, with {len(baseline['findings'])} known findings still reproducing"
cmd = 'gate/verify --mutants'
bounds = '; '.join(f"{k}: {', '.join(v['constants'])}" for k, v in J('checks.json')['specs'].items())

label = {
  'schema': 'house-gradient-v1',
  'artifact': {'name': 'color-tool implicit state machines', 'kind': 'app', 'identity': identity,
               'source': f'color-tool-kmeans@{sync}; identity = sha256 over (path, NUL, bytes, NUL) of the SKILL.md coverage-record files at that commit, in listed order (tools/label.py)'},
  'position': 'asserted',
  'claims': [
    {'id': 'M1', 'statement': 'specs/*.tla, each rule in checks.json',
     'gloss': f'Within the stated bounds, every ordering of the modelled actions keeps the {len(holds)} hold rules and breaks the {len(finds)} finding rules, as recorded.',
     'tier': 'classically verified', 'scope': 'model',
     'bridge': {'tier': 'tested', 'how': 'each rule has a code twin in harness/ (a hold or a finding replay on the real modules); verify.mjs refuses a run where model and code disagree'},
     'qualifiers': {'bound': bounds, 'mutation': {'killed': len(model_kills), 'of': len(holds), 'kills': model_kills, 'survivors': []}},
     'evidence': {'tool': 'tlc', 'tool_version': f'TLC2 1.7.4 (tla2tools.jar sha256 {jar})', 'command': cmd,
                  'last_result': f"{sum(1 for m in latest['model'] if m['outcome'] == 'held')} rules held and {sum(1 for m in latest['model'] if m['outcome'] == 'violated')} violated as baseline.json expects; {len(model_kills)} of {len(holds)} hold mutants violated; {sum(1 for m in fixed if m['outcome'] == 'held')} of {len(checks)} rules held under the proposed fix",
                  'spec_sha256': spec_sha, 'bound': bounds,
                  'trusted': ['native commands complete or fail once', "Svelte's microtask flush order", 'one view mounted at a time', 'the atomicity rules in SKILL.md']},
     'gaps': ['SKILL.md#scope-in-house-tiers', 'SEMANTIC-MODEL.md#5-machines-and-how-the-gate-covers-them']},
    {'id': 'C1', 'statement': 'harness/*.spec.ts hold() and finding() cases',
     'gloss': f'{len(ts_holds)} holds pass and {len(ts_finds)} finding replays still show their bug, on the real TypeScript and Svelte effects with native calls mocked.',
     'tier': 'tested', 'scope': 'artifact',
     'qualifiers': {'conditional': ['native calls are deferred promises resolved by the test (harness/setup-mocks.ts)', 'the DOM is happy-dom 14.12.3, not WebKit', 'F-K1 and F-K2 fix the <video> event order by hand'],
                    'mutation': mutation(ts_targets)},
     'evidence': {'suite': 'harness/', 'suite_manifest_sha256': suite_sha, 'command': cmd, 'result_line': pass_line,
                  'oracle': "each hold's own assertions; each replay's correct-behaviour predicate (harness/fixture.ts finding())"},
     'gaps': ['SKILL.md#scope-in-house-tiers']},
    {'id': 'N1', 'statement': 'harness/native/prune_tests.rs against prune_sibling_pngs in src-tauri/src/ffmpeg.rs',
     'gloss': 'The real frame prune keeps the newest files of a prefix and the one just written, leaves other prefixes alone, and deletes another video\'s frame after 80 writes.',
     'tier': 'tested', 'scope': 'artifact',
     'qualifiers': {'mutation': mutation(nat_targets)},
     'evidence': {'suite': 'harness/native/', 'suite_manifest_sha256': suite_sha, 'command': cmd, 'result_line': pass_line,
                  'oracle': 'the assertions in prune_tests.rs; F-N1 panics FINDING-GONE if the other video\'s frame survives'}},
    {'id': 'S1', 'statement': 'harness/library.spec.ts H-L1',
     'gloss': 'After sampled sequences of library operations, selection and pins stay inside the library.',
     'tier': 'sampled', 'scope': 'artifact',
     'evidence': {'generator': 'fast-check fc.array(op, {maxLength: 24}) over ids a, b, c (stills) and v (video)', 'seeds': [20261109], 'count': 300,
                  'classes_generated': ['setFile', 'appendFile', 'removeFile', 'switchToFile', 'togglePin on a present entry', 'clearFile'],
                  'classes_never_generated': ['switchToVideo and its 150 ms timer', 'any passage of time', 'a mounted view', 'a second video', 'two entries with one id and different paths'],
                  'command': cmd, 'last_result': 'H-L1 passed (300 runs)'}},
    {'id': 'A1', 'statement': 'SEMANTIC-MODEL.md sections 1-3 and 4.4; flows/FLOWS.md; clauses in baseline.json harm lines marked inferred, reasoned, or read, not replayed',
     'gloss': 'The map of state, transitions and dependencies, the work that never reaches the screen, and the user flows, as read from the code.',
     'tier': 'asserted', 'scope': 'artifact',
     'evidence': {'who': 'cleanup-Color_Tool_K-Means (Claude Opus 5.5, session 919f6c87)', 'grounds': f'reading the code at {sync[:12]}', 'since': '2026-11-09'}},
  ],
  'reviewed': {'statements': 'drafted', 'by': ['cleanup-Color_Tool_K-Means'], 'when': '2026-11-09',
               'note': 'Genga (Review Lead) read F-C1, F-V1, the F-L2 click path and the prune against the code and replayed F-C1, F-V1, F-C2, F-L2. Nothing else has a second reader.'},
}
with open(os.path.join(HERE, 'GRADIENT.json'), 'w') as f:
    json.dump(label, f, indent=1)
    f.write('\n')
# The repo's commit hook formats JSON with Prettier, so format before hashing.
app = os.path.join(ROOT, 'tauri-app')
subprocess.run([os.path.join(app, 'node_modules', '.bin', 'prettier'), '--config', os.path.join(app, 'prettier.config.mjs'),
                '--log-level', 'warn', '--write', os.path.join(HERE, 'GRADIENT.json')], cwd=app, check=True)

manifest = ['SKILL.md', 'SEMANTIC-MODEL.md', 'GRADIENT.json', 'verify', 'verify.mjs', 'checks.json', 'mutants.json',
            'baseline.json', 'tools/tla2tools.jar', 'tools/label.py', 'flows/FLOWS.md'] + specs + \
           [p for p in suite if p.startswith('harness/')]
with open(os.path.join(HERE, 'MANIFEST.sha256'), 'w') as f:
    for p in manifest:
        f.write(f'{hashlib.sha256(read(p)).hexdigest()}  {p}\n')
print('wrote GRADIENT.json and MANIFEST.sha256 (%d files); MANIFEST sha256 %s' %
      (len(manifest), hashlib.sha256(read('MANIFEST.sha256')).hexdigest()))
