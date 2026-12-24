// /ranks, /votes and /runs show shortened wallets only. Reads the built site
// (run `npm run build` first; CI does).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve(import.meta.dirname, '../dist');

// Exactly 40 hex digits, so 64-digit transaction hashes do not match.
const fullWallet = /0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/;

for (const page of ['ranks', 'votes', 'runs']) {
  test(`/${page} has no full wallet address`, () => {
    const html = fs.readFileSync(path.join(dist, page, 'index.html'), 'utf-8');
    assert.equal(html.match(fullWallet)?.[0], undefined);
  });
}
