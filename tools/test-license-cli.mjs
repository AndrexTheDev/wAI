import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as ed from '@noble/ed25519';
import { bytesToHex, issueLicense } from '../packages/shared/src/license.ts';

const cli = (args, key) => spawnSync(process.execPath, ['tools/license-cli.mjs', ...args], {
  encoding: 'utf8', env: { ...process.env, ...(key ? { WAI_ISSUER_KEY: key } : {}) },
});
test('CLI and app verifier agree for signed valid, expired, and invalid payloads', async () => {
  // Ephemeral fixture only; no issuer key file is read or changed.
  const secret = ed.utils.randomSecretKey();
  const publicKey = bytesToHex(await ed.getPublicKeyAsync(secret));
  const payload = { p: 'wai', plan: 'pro', id: 'WAI-TEST', iat: 1000 };
  const valid = await issueLicense(payload, secret);
  const expired = await issueLicense({ ...payload, exp: 1001 }, secret);
  const invalid = await issueLicense({ ...payload, exp: '1001' }, secret);
  assert.equal(cli(['verify', valid], publicKey).status, 0);
  assert.equal(cli(['verify', expired], publicKey).status, 3);
  const result = cli(['verify', invalid], publicKey);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /malformed/);
  assert.equal(cli(['verify', 'WAI1.bnVsbA.AAAA'], publicKey).status, 2);
});
test('invalid issuance options are rejected before loading an issuer key', () => {
  for (const args of [['--id', '../escape'], ['--days', 'NaN'], ['--seats', '0'], ['--seats'], ['--plan', 'other'], ['--sub', 'x'.repeat(15000)]]) {
    const result = cli(['issue', ...args]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Cannot issue licence/);
  }
});
