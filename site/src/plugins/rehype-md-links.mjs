// Rehype plugin: markdown keeps relative `.md` links, so they work when the
// files are read on GitHub. At build time, point them at the site's pages.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { visit } from 'unist-util-visit';

// Folders that become pages, see content.config.ts.
const COLLECTIONS = ['reference', 'research', 'whitepaper'];

// Same slug the Astro glob loader gives a content file.
const slugify = (segment) =>
  segment.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, '').replace(/ /g, '-');

/** Site URL for a relative `.md` href in `sourceFile`, or null to leave it alone. */
export function siteHref(href, sourceFile) {
  if (!href || /^([a-z][a-z0-9+.-]*:|\/|#)/i.test(href)) return null;
  const [, file, suffix] = href.match(/^([^?#]*)(.*)$/);
  if (!/\.md$/i.test(file)) return null;
  const target = path.resolve(path.dirname(sourceFile), decodeURIComponent(file));
  if (!existsSync(target)) return null;
  // The repo root is the folder above the collection folder the source is in.
  const dirs = sourceFile.split(/[\\/]/);
  const top = dirs.findLastIndex((d) => COLLECTIONS.includes(d));
  if (top < 0) return null;
  const root = dirs.slice(0, top).join(path.sep);
  const [collection, ...rest] = path.relative(root, target).split(path.sep);
  if (!COLLECTIONS.includes(collection)) return null;
  const id = rest.join('/').replace(/\.md$/i, '').split('/').map(slugify).join('/').replace(/(^|\/)index$/, '');
  return `/${collection}${id ? `/${id}` : ''}${suffix}`;
}

export default function rehypeMdLinks() {
  return (tree, vfile) => {
    if (!vfile.path) return;
    visit(tree, 'element', (node) => {
      if (node.tagName !== 'a') return;
      const to = siteHref(node.properties?.href, vfile.path);
      if (to) node.properties.href = to;
    });
  };
}
