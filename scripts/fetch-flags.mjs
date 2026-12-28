// Download any flag in content/atlas.yaml that images/flags/ lacks, from
// flagcdn.com (public domain), and record its credit.
import { existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parse as parseYaml } from 'yaml';

const root = path.resolve(import.meta.dirname, '..');
const creditsFile = path.join(root, 'images', 'credits.json');
const credit = {
  author: 'Flagpedia / flagcdn.com',
  license: 'Public domain',
  sourceUrl: 'https://flagpedia.net/about',
};

const atlas = parseYaml(await readFile(path.join(root, 'content', 'atlas.yaml'), 'utf8'));
const credits = JSON.parse(await readFile(creditsFile, 'utf8'));
let fetched = 0;

for (const { code } of atlas) {
  const key = `flags/${code.toLowerCase()}.svg`;
  const file = path.join(root, 'images', key);
  if (!existsSync(file)) {
    const url = `https://flagcdn.com/${code.toLowerCase()}.svg`;
    const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    const svg = await res.text();
    // Anything but a plain picture is refused.
    if (!/^(<\?xml[^>]*>\s*)?<svg[\s>]/.test(svg) || /<script|<foreignObject|\son\w+=/i.test(svg)) {
      throw new Error(`${url}: not a plain SVG`);
    }
    await writeFile(file, svg);
    fetched += 1;
  }
  credits[key] = credit;
}

const sorted = Object.fromEntries(Object.entries(credits).sort(([a], [b]) => a.localeCompare(b)));
await writeFile(creditsFile, `${JSON.stringify(sorted, null, 2)}\n`);
console.log(`${fetched} flag(s) downloaded`);
