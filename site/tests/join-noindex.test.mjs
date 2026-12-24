// Reads the built site (run `npm run build` first; CI does).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve(import.meta.dirname, '../dist');
const read = (p) => fs.readFileSync(path.join(dist, p), 'utf-8');

test('/join carries robots noindex', () => {
  const html = read('join/index.html');
  assert.match(html, /<meta name="robots" content="[^"]*noindex[^"]*"/);
});

test('/join is excluded from the sitemap', () => {
  const files = fs.readdirSync(dist).filter((f) => /^sitemap.*\.xml$/.test(f));
  assert.ok(files.length > 0, 'sitemap files exist');
  for (const f of files) assert.doesNotMatch(read(f), /fractal\.thezao\.com\/join/);
});

test('/join is hidden from Pagefind and not linked from the home page nav', () => {
  assert.match(read('join/index.html'), /data-pagefind-ignore/);
  assert.doesNotMatch(read('index.html'), /href="\/join/);
});

test('other pages are still indexable', () => {
  assert.doesNotMatch(read('index.html'), /name="robots"/);
});

test('/join ships no fixed Jitsi room or password', () => {
  const html = read('join/index.html');
  assert.doesNotMatch(html, /meet\.jit\.si\/[A-Za-z0-9]/);
  assert.doesNotMatch(html, /password["']?\s*[:=]\s*["'][^"']+["']/i);
});
