/** Sequential browser suite for synthetic, isolated fixtures; no real device. */
import { spawn } from 'node:child_process';

// Keep this list explicit: missing or skipped tests must never produce a green CI.
export const criticalBrowserTests = Object.freeze([
  'anchor-priority', 'anchor-commit-ui', 'anchor-queue', 'anchor-ids',
  'share-ids', 'share-intake', 'browser-safety', 'backup-copies',
  'backup-media-identities', 'import-storage', 'multitab-storage', 'stored-anchors', 'unknown-categories',
  'media-ids', 'photo-lifecycle', 'photo-browser', 'media-display',
  'parking-reminder', 'parking-deletion', 'android-back', 'sensor-lifecycle',
  'trail-gaps', 'trail-capacity', 'proximity-accuracy',
]);

/** Spawn without a shell. Reject on error, timeout, signal, or nonzero status. */
export function runProcess(command, args, { cwd, env = process.env, timeoutMs = 180_000, stdio = 'inherit', signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('process aborted')); return; }
    const detached = process.platform !== 'win32';
    const child = spawn(command, args, { cwd, env, stdio, detached });
    let reason;
    const kill = () => {
      try {
        if (detached && child.pid) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch (error) {
        if (error.code !== 'ESRCH') console.error(`Unable to stop child: ${error.message}`);
      }
    };
    const abort = () => { reason = 'aborted'; kill(); };
    signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => { reason = `timed out after ${timeoutMs} ms`; kill(); }, timeoutMs);
    child.once('error', (error) => { clearTimeout(timer); signal?.removeEventListener('abort', abort); reject(error); });
    child.once('close', (code, exitSignal) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      if (reason) reject(new Error(`${command} ${reason}`));
      else if (code !== 0) reject(new Error(`${command} failed (exit ${code}, signal ${exitSignal ?? 'none'})`));
      else resolve();
    });
  });
}

export async function runBrowserTests(tests, url, { cwd, env = process.env, signal } = {}) {
  for (const name of tests) {
    if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`Invalid test name: ${name}`);
    console.log(`\n--- browser test: ${name} ---`);
    await runProcess(process.execPath, [`tools/test-${name}.mjs`, url], { cwd, env, signal });
  }
}

/** Narrow regression guard for CI wiring; not an audit of all workflow security. */
export function criticalCiProblems(workflow, scripts) {
  const problems = [];
  for (const event of ['push', 'pull_request']) {
    if (!Object.hasOwn(workflow?.on ?? {}, event) || workflow.on[event] !== null) problems.push(`${event} must run without event filters`);
  }
  const job = (name) => {
    const value = workflow?.jobs?.[name];
    if (!value || value.if !== undefined || value['continue-on-error']) problems.push(`job ${name} is missing or optional`);
    return value;
  };
  const requiredStep = (value, command) => {
    const step = value?.steps?.find((entry) => typeof entry.run === 'string' && entry.run.trim() === command);
    if (!step || step.if !== undefined || step['continue-on-error']) problems.push(`required CI step missing or optional: ${command}`);
  };
  requiredStep(job('verify'), 'npm run verify');
  const browser = job('browser-safety');
  requiredStep(browser, 'npx playwright install --with-deps chromium --only-shell');
  requiredStep(browser, 'npm run test:browser-critical');
  if (!scripts?.verify?.includes('npm run test:browser-suite-unit')) problems.push('verify must run the browser suite guard');
  if (scripts?.['test:browser-critical'] !== 'node tools/run-critical-browser.mjs') problems.push('critical browser command changed or missing');
  return problems;
}
