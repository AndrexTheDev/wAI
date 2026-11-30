#!/usr/bin/env node
/** Isolated local Vite server and sequential browser regressions for CI. */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { criticalBrowserTests, runBrowserTests } from './browser-suite.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = path.join(root, 'packages/app');
const abort = new AbortController();
const interrupted = () => abort.abort();
process.once('SIGINT', interrupted);
process.once('SIGTERM', interrupted);
let server;
try {
  // Port 0 avoids conflicts with developers' running previews; Vite owns the
  // socket until close, so there is no check-then-bind port race.
  server = await createServer({ root: app, configFile: path.join(app, 'vite.config.ts'), server: { host: '127.0.0.1', port: 0, strictPort: true }, logLevel: 'error' });
  await server.listen();
  if (abort.signal.aborted) throw new Error('browser suite aborted');
  const address = server.httpServer?.address();
  if (!address || typeof address === 'string') throw new Error('Vite did not expose a TCP port');
  const url = `http://127.0.0.1:${address.port}/`;
  console.log(`Browser fixtures: ${url} (${criticalBrowserTests.length} scripts, sequential)`);
  await runBrowserTests(criticalBrowserTests, url, { cwd: root, signal: abort.signal });
  console.log('\nCritical browser suite passed. These synthetic fixtures are not Android device tests.');
} catch (error) {
  console.error('Critical browser suite failed:', error);
  process.exitCode = 1;
} finally {
  if (server) await server.close();
  process.removeListener('SIGINT', interrupted);
  process.removeListener('SIGTERM', interrupted);
}
