import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parse } from 'yaml';
import { criticalBrowserTests, criticalCiProblems, runBrowserTests, runProcess } from './browser-suite.mjs';

const root = path.resolve(import.meta.dirname, '..');
test('browser manifest is explicit, unique and all listed scripts exist', async () => {
  assert.ok(criticalBrowserTests.length >= 20);
  assert.equal(new Set(criticalBrowserTests).size, criticalBrowserTests.length);
  for (const name of criticalBrowserTests) {
    assert.match(name, /^[a-z0-9-]+$/);
    assert.ok((await readFile(path.join(root, 'tools', `test-${name}.mjs`), 'utf8')).length > 0);
  }
  for (const required of ['anchor-priority', 'browser-safety', 'multitab-storage', 'unknown-categories', 'parking-reminder', 'sensor-lifecycle', 'trail-capacity']) {
    assert.ok(criticalBrowserTests.includes(required));
  }
});
test('process runner propagates errors, signals, timeouts and aborts', async () => {
  await runProcess(process.execPath, ['-e', 'process.exit(0)'], { stdio: 'ignore', timeoutMs: 5000 });
  await assert.rejects(runProcess(process.execPath, ['-e', 'process.exit(7)'], { stdio: 'ignore', timeoutMs: 5000 }), /exit 7/);
  await assert.rejects(runProcess(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', timeoutMs: 100 }), /timed out/);
  const controller = new AbortController();
  const pending = runProcess(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, /aborted/);
  await assert.rejects(runProcess('wai-no-such-executable', [], { stdio: 'ignore', timeoutMs: 1000 }), /ENOENT/);
  await assert.rejects(runBrowserTests(['../escape'], 'http://127.0.0.1/', { cwd: root }), /Invalid test name/);
});
test('browser suite stops on the first failing script and never skips ahead', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'wai-browser-suite-'));
  try {
    await mkdir(path.join(dir, 'tools'));
    await writeFile(path.join(dir, 'tools/test-first.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync(process.argv[2], 'first\\n');`);
    await writeFile(path.join(dir, 'tools/test-fails.mjs'), 'process.exit(9);');
    await writeFile(path.join(dir, 'tools/test-last.mjs'), `import { appendFileSync } from 'node:fs'; appendFileSync(process.argv[2], 'last\\n');`);
    const output = path.join(dir, 'visited');
    await assert.rejects(runBrowserTests(['first', 'fails', 'last'], output, { cwd: dir }), /exit 9/);
    assert.equal(await readFile(output, 'utf8'), 'first\n');
  } finally { await rm(dir, { recursive: true, force: true }); }
});
test('CI runs full verification and the critical browser suite on push and pull requests', async () => {
  const workflow = parse(await readFile(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
  const scripts = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8')).scripts;
  assert.deepEqual(criticalCiProblems(workflow, scripts), []);
  const changed = (edit) => { const copy = structuredClone(workflow); edit(copy); return criticalCiProblems(copy, scripts); };
  assert.ok(changed(w => { delete w.on.pull_request; }).length);
  assert.ok(changed(w => { w.on.push = { paths: ['docs/**'] }; }).length);
  assert.ok(changed(w => { w.jobs['browser-safety'].if = 'false'; }).length);
  assert.ok(changed(w => { w.jobs.verify.steps.find(s => s.run === 'npm run verify')['continue-on-error'] = true; }).length);
  assert.ok(changed(w => { w.jobs['browser-safety'].steps = w.jobs['browser-safety'].steps.filter(s => s.run !== 'npm run test:browser-critical'); }).length);
  assert.ok(criticalCiProblems(workflow, { ...scripts, verify: 'npm test' }).length);
});

test('automated report workflows never commit or push; reports stay available as artifacts', async () => {
  for (const file of ['walkthrough.yml', 'tap-targets.yml']) {
    const workflow = parse(await readFile(path.join(root, '.github/workflows', file), 'utf8'));
    assert.equal(workflow.on.workflow_dispatch.inputs.commit.default, false, `${file}: commits are opt-in`);
    assert.ok(Object.hasOwn(workflow.on, 'pull_request'), `${file}: run on relevant PRs`);
    const steps = Object.values(workflow.jobs).flatMap(job => job.steps);
    const writers = steps.filter(step => typeof step.run === 'string' && /\bgit\s+(?:push|commit)\b/.test(step.run));
    assert.equal(writers.length, 1, `${file}: only one report-writing step`);
    assert.equal(writers[0].if, "${{ success() && github.event_name == 'workflow_dispatch' && inputs.commit }}");
    assert.ok(steps.some(step => step.uses === 'actions/upload-artifact@v5' && step.if === 'always()'), `${file}: report artifact`);
  }
});
