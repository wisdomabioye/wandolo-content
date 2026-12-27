// originals/countries/<cc>/*.{jpg,png} → images/countries/<cc>/*.webp, and
// merge the per-country `_credits.json` files into images/credits.json.
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const from = path.join(root, 'originals');
const to = path.join(root, 'images');
const creditsFile = path.join(to, 'credits.json');
const toWebp = (p) => p.replace(/\.(jpe?g|png)$/i, '.webp');

const credits = existsSync(creditsFile) ? JSON.parse(await readFile(creditsFile, 'utf8')) : {};
let written = 0;

for (const entry of await readdir(from, { recursive: true })) {
  const source = path.join(from, entry);
  const rel = entry.split(path.sep).join('/');
  if (path.basename(rel) === '_credits.json') {
    for (const [key, c] of Object.entries(JSON.parse(await readFile(source, 'utf8')))) {
      credits[toWebp(key)] = { author: c.author, license: c.license, sourceUrl: c.sourceUrl };
    }
  } else if (/\.(jpe?g|png)$/i.test(rel)) {
    const target = path.join(to, toWebp(rel));
    if (existsSync(target)) continue; // delete the .webp to re-encode
    await mkdir(path.dirname(target), { recursive: true });
    await sharp(source)
      .rotate()
      .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 72 })
      .toFile(target);
    written += 1;
  }
}

const sorted = Object.fromEntries(Object.entries(credits).sort(([a], [b]) => a.localeCompare(b)));
await writeFile(creditsFile, `${JSON.stringify(sorted, null, 2)}\n`);
console.log(`${written} image(s) written, ${Object.keys(sorted).length} credit(s)`);
