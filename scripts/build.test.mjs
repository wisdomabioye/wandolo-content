import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { build, encodeCountry, encodeOrder, stableId } from './build.mjs';

const repo = path.resolve(import.meta.dirname, '..');
const work = await mkdtemp(path.join(tmpdir(), 'content-'));
after(() => rm(work, { recursive: true, force: true }));
await cp(path.join(repo, 'content'), path.join(work, 'content'), { recursive: true });
await cp(path.join(repo, 'images'), path.join(work, 'images'), { recursive: true });

/** Run the build with one file temporarily changed. */
async function withFile(rel, change, run) {
  const file = path.join(work, rel);
  const original = await readFile(file, 'utf8');
  await writeFile(file, change(original));
  try {
    await run();
  } finally {
    await writeFile(file, original);
  }
}

test('ids and answer encodings are stable', () => {
  assert.equal(stableId('country:JP'), stableId('country:JP'));
  assert.notEqual(stableId('country:JP'), stableId('country:PE'));
  // The app's tests pin the same values.
  assert.equal(encodeOrder([2, 0, 3, 1]), 141);
  assert.equal(encodeCountry('NG'), 344);
});

test('the same input gives the same content version', async () => {
  const a = await build(work);
  const b = await build(work);
  assert.equal(a.contentVersion, b.contentVersion);
});

test('every published question has a topic and a valid answer', async () => {
  const { snapshot } = await build(work);
  const topics = new Set(snapshot.taxonomy.topics.map((t) => t.slug));
  for (const q of snapshot.questions) {
    assert.ok(topics.has(q.topic), q.slug);
    if (q.type === 'map_tap') assert.equal(q.options.length, 0, q.slug);
    else if (q.type !== 'put_in_order') assert.ok(q.options[q.correctIndex], q.slug);
  }
});

test('the atlas lists every country once, with its flag', async () => {
  const { snapshot } = await build(work);
  assert.equal(snapshot.atlas.length, 195);
  assert.ok(snapshot.atlas.every((a) => a.flagUrl.startsWith('images/flags/')));
  assert.ok(snapshot.atlas.every((a) => a.areaKm2 > 0));
});

test('flags are published from this repo', async () => {
  const { snapshot } = await build(work);
  const flags = [
    ...snapshot.countries.map((c) => c.flagUrl),
    ...snapshot.questions.filter((q) => q.type === 'flag_match').flatMap((q) => q.options),
  ];
  assert.ok(flags.every((f) => f.startsWith('images/flags/')));
});

test('drafts are left out when publishDrafts is off', async () => {
  await withFile(
    'content/config.yaml',
    () => 'publishDrafts: false\n',
    async () => {
      const { snapshot } = await build(work);
      assert.ok(snapshot.questions.every((q) => q.status === 'reviewed'));
      assert.ok(snapshot.countries.every((c) => c.facts.every((f) => f.status === 'reviewed')));
    },
  );
});

test('a reviewed fact without a source fails the build', async () => {
  await withFile(
    'content/countries/JP/facts.yaml',
    (s) => s.replace('status: draft', 'status: reviewed'),
    () => assert.rejects(build(work), /needs a source/),
  );
});

test('a one-sided border fails the build', async () => {
  await withFile(
    'content/countries/DE/profile.yaml',
    (s) => s.replace(/^ {2}- FR\n/m, ''),
    () => assert.rejects(build(work), /not the other way round/),
  );
});

test('an image without a licence fails the build', async () => {
  await withFile(
    'images/credits.json',
    (s) => {
      const credits = JSON.parse(s);
      credits['countries/jp/hero.webp'].license = '';
      return JSON.stringify(credits);
    },
    () => assert.rejects(build(work), /without author and licence/),
  );
});
