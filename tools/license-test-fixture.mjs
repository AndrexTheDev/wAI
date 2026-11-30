/** Ephemeral test-only issuer. Replaces a Vite module in a browser context, never a production key. */
import * as ed from '@noble/ed25519';
import { bytesToHex, issueLicense } from '../packages/shared/src/license.ts';
const secret = ed.utils.randomSecretKey();
export const testPublicKey = bytesToHex(await ed.getPublicKeyAsync(secret));
export const testLicense = async (overrides = {}) => ({
  plan: 'pro',
  token: await issueLicense({ p: 'wai', plan: 'pro', id: 'WAI-TEST-FIXTURE', iat: 1000, ...overrides }, secret),
});
export const testPro = await testLicense();
export async function installTestIssuer(context) {
  await context.route('**/license-key.ts*', route => route.fulfill({
    status: 200,
    contentType: 'text/javascript',
    body: `export const ISSUER_PUBLIC_KEY = ${JSON.stringify(testPublicKey)}; export const ISSUER_KEY_CREATED_AT = 'test-only';`,
  }));
}
