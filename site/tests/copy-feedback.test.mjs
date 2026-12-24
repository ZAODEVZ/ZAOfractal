// Runs the copy-button script from the built site (run `npm run build` first; CI does).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const dist = path.resolve(import.meta.dirname, '../dist');

// The script is bundled either inline in a page or as a file under _astro.
function copyScript() {
  const astro = path.join(dist, '_astro');
  const inline = [...fs.readFileSync(path.join(dist, 'index.html'), 'utf-8')
    .matchAll(/<script type="module">([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  const files = fs.readdirSync(astro).filter((f) => f.endsWith('.js'))
    .map((f) => fs.readFileSync(path.join(astro, f), 'utf-8'));
  const found = [...inline, ...files].find((code) => code.includes('Copy failed'));
  assert.ok(found, 'copy script is in the build');
  return found;
}

test('a successful retry on a code block restores the icon at once', async () => {
  const listeners = [];
  let fail = true;
  vm.runInNewContext(copyScript(), {
    document: { addEventListener: (type, fn) => listeners.push(fn), querySelector: () => null },
    navigator: { clipboard: { writeText: async () => { if (fail) throw new Error('denied'); } } },
    setTimeout: () => 1,
    clearTimeout: () => {},
  });

  const classes = new Set(['copy']);
  const btn = {
    innerHTML: '<svg></svg>',
    set textContent(value) { this.innerHTML = value; },
    dataset: {},
    classList: {
      contains: (name) => classes.has(name),
      toggle: (name, on) => { if (on) classes.add(name); else classes.delete(name); },
      remove: (name) => classes.delete(name),
    },
    parentElement: { querySelector: () => ({ innerText: 'npm test' }), innerText: 'npm test' },
  };
  const target = { closest: (selector) => (selector.startsWith('button') ? btn : null) };
  const click = () => Promise.all(listeners.map((fn) => fn({ target })));

  await click();
  assert.equal(btn.innerHTML, 'Copy failed');

  fail = false;
  await click();
  assert.equal(btn.innerHTML, '<svg></svg>');
  assert.ok(classes.has('copied'), 'success is shown by the copied class');
});
