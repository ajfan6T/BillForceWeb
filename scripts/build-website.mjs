/**
 * Build the BILLFORCE website (published on GitHub Pages by .github/workflows/pages.yml) into dist-website/:
 * the pages in website/ with the current version filled in, plus the logo and the CNAME file for billforce.in.
 *
 * Shared parts: a page includes website/_partials/<name>.html with <!-- @include name -->. {{ROOT}} becomes the
 * relative way back to the site root ("./" or "../"), so links work at any depth and when opened from disk.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'website');
const out = path.join(root, 'dist-website');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const partialsDir = path.join(src, '_partials');
const partials = Object.fromEntries(
  fs.readdirSync(partialsDir).filter((f) => f.endsWith('.html')).map((f) => [f.slice(0, -5), fs.readFileSync(path.join(partialsDir, f), 'utf8')]),
);

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true, filter: (from) => !from.startsWith(partialsDir) });
for (const file of fs.readdirSync(out, { recursive: true })) {
  const p = path.join(out, String(file));
  if (!p.endsWith('.html')) continue;
  const rel = path.relative(out, p);
  const depth = rel.split(path.sep).length - 1;
  // The 404 page is served at any address, so it links from the site root.
  const rootPath = rel === '404.html' ? '/' : depth === 0 ? './' : '../'.repeat(depth);
  const html = fs.readFileSync(p, 'utf8').replace(/<!-- @include ([\w-]+) -->/g, (_, name) => {
    if (!(name in partials)) throw new Error(`${rel}: no partial called ${name}`);
    return partials[name].trim();
  });
  if (html.includes('@include')) throw new Error(`${rel}: an include was not filled in`);
  fs.writeFileSync(p, html.replaceAll('{{ROOT}}', rootPath).replaceAll('{{VERSION}}', version));
}
fs.copyFileSync(path.join(root, 'public/icon.svg'), path.join(out, 'icon.svg'));
fs.copyFileSync(path.join(root, 'electron/assets/icon.png'), path.join(out, 'icon.png'));
// Serve the files as they are (no Jekyll processing on GitHub Pages).
fs.writeFileSync(path.join(out, '.nojekyll'), '');
// The website's own domain (GitHub Pages serves it there; the old github.io address redirects to it).
fs.writeFileSync(path.join(out, 'CNAME'), 'billforce.in\n');
console.log(`Website built in ${path.relative(root, out)}/ (version ${version})`);
