// The built-site test reads dist/ (run `npm run build` first; CI does).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { siteHref } from '../src/plugins/rehype-md-links.mjs';

const root = path.resolve(import.meta.dirname, '../..');
const from = (p) => path.join(root, p);
const dist = from('site/dist');

test('relative .md links map to site routes', () => {
  assert.equal(siteHref('05-eden-fractal.md', from('reference/README.md')), '/reference/05-eden-fractal');
  assert.equal(siteHref('../whitepaper/README.md', from('research/README.md')), '/whitepaper/readme');
  assert.equal(
    siteHref('../primary-sources/respect-deep-dive.md#gini', from('research/context/INDEX.md')),
    '/research/primary-sources/respect-deep-dive#gini',
  );
  assert.equal(siteHref('context/INDEX.md', from('research/README.md')), '/research/context');
  assert.equal(siteHref('ZAO-Fractal-Whitepaper.md', from('whitepaper/README.md')), '/whitepaper/zao-fractal-whitepaper');
});

test('other links are left alone', () => {
  const source = from('reference/README.md');
  for (const href of ['https://example.com/a.md', '/reference/05-eden-fractal', '#top', 'missing.md', '../README.md', 'image.png']) {
    assert.equal(siteHref(href, source), null, href);
  }
});

test('every internal link on the built site resolves', () => {
  const pages = fs.readdirSync(dist, { recursive: true }).filter((f) => f.endsWith('.html'));
  assert.ok(pages.length > 0, 'built pages exist');
  // Compare names exactly: the live host is case-sensitive, Windows and macOS are not.
  const files = new Set(
    fs.readdirSync(dist, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => path.join(e.parentPath, e.name)),
  );
  const broken = [];
  for (const page of pages) {
    const url = '/' + page.split(path.sep).join('/').replace(/(^|\/)index\.html$/, '').replace(/\.html$/, '');
    const html = fs.readFileSync(path.join(dist, page), 'utf-8');
    for (const [, href] of html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)) {
      const to = new URL(href.replace(/&amp;/g, '&'), 'https://fractal.thezao.com' + url);
      if (to.host !== 'fractal.thezao.com') continue;
      const file = path.join(dist, decodeURIComponent(to.pathname));
      if (![file, path.join(file, 'index.html'), `${file}.html`].some((f) => files.has(f))) broken.push(`${url} -> ${href}`);
    }
  }
  assert.deepEqual(broken, []);
});

test('source markdown uses no root-relative page links', () => {
  // They work on the site and 404 when the file is read on GitHub.
  const bad = [];
  for (const dir of ['reference', 'research', 'whitepaper']) {
    for (const f of fs.readdirSync(from(dir), { recursive: true }).filter((f) => f.endsWith('.md'))) {
      const text = fs.readFileSync(path.join(from(dir), f), 'utf-8');
      if (/\]\(\/(reference|research|whitepaper)\b/.test(text)) bad.push(`${dir}/${f}`);
    }
  }
  assert.deepEqual(bad, []);
});
