// content/ + images/ → dist/v1/{manifest.json, index.json, countries/XX.json,
// images/, credits.html}, plus .snapshot/catalog.json (everything in one file,
// for bundling into the app).
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse as parseYaml } from 'yaml';
import { generate, shuffle } from './generate.mjs';
import * as S from './schema.mjs';

const sha = (data) => createHash('sha256').update(data).digest('hex');

/** A stable UUID derived from a content key, so ids never change between builds. */
export function stableId(key) {
  const h = sha(key);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

// The app decodes these two; keep them in step with packages/shared/src/game/answers.ts.
export const encodeOrder = (order) => order.reduce((acc, i) => acc * order.length + i, 0);
export const encodeCountry = (c) => (c.charCodeAt(0) - 65) * 26 + (c.charCodeAt(1) - 65);

function check(schema, value, file) {
  const result = schema.safeParse(value);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
    throw new Error(`${file}\n  ${issues.join('\n  ')}`);
  }
  return result.data;
}

function unique(values, what) {
  const seen = new Set();
  for (const v of values) {
    if (seen.has(v)) throw new Error(`Duplicate ${what}: ${v}`);
    seen.add(v);
  }
}

const yamlNames = async (dir) =>
  (await readdir(dir).catch(() => []))
    .filter((f) => f.endsWith('.yaml') && !f.startsWith('_'))
    .sort();

export async function build(root, out = path.join(root, 'dist', 'v1')) {
  const content = path.join(root, 'content');
  const load = async (rel, schema) =>
    check(schema, parseYaml(await readFile(path.join(content, rel), 'utf8')), rel);
  const loadDir = async (dir, schema) => {
    const items = [];
    for (const file of await yamlNames(path.join(content, dir))) {
      items.push(await load(`${dir}/${file}`, schema));
    }
    unique(items.map((i) => i.slug), `slug in ${dir}`);
    return items.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  };

  const config = await load('config.yaml', S.Config);
  const taxonomy = await load('taxonomy.yaml', S.Taxonomy);
  const generators = await load('generators.yaml', S.Generators);
  const topics = new Set(taxonomy.topics.map((t) => t.slug));
  const tags = new Set(taxonomy.tags);
  const publishable = (entry) => config.publishDrafts || entry.status === 'reviewed';

  function checkEntry(entry, topic, file) {
    if (!topics.has(topic)) throw new Error(`${file}: unknown topic "${topic}"`);
    for (const tag of entry.tags) {
      if (!tags.has(tag)) throw new Error(`${file}: unknown tag "${tag}"`);
    }
  }

  const creditMap = JSON.parse(await readFile(path.join(root, 'images', 'credits.json'), 'utf8'));
  const used = new Map(); // image key → versioned catalog path

  /** `countries/ng/hero.webp` → `images/countries/ng/hero.webp?v=<hash>` */
  async function image(key) {
    if (/^https?:\/\//.test(key)) return key;
    if (!used.has(key)) {
      const bytes = await readFile(path.join(root, 'images', key)).catch(() => {
        throw new Error(`Missing image: images/${key}`);
      });
      const credit = creditMap[key];
      if (!credit?.author || !credit.license) {
        throw new Error(`Image without author and licence in images/credits.json: ${key}`);
      }
      used.set(key, `images/${key}?v=${sha(bytes).slice(0, 10)}`);
    }
    return used.get(key);
  }

  // ─── read every country ──────────────────────────────────────────────────

  const entries = await readdir(path.join(content, 'countries'), { withFileTypes: true });
  const sources = [];
  for (const dir of entries.filter((e) => e.isDirectory()).map((e) => e.name).sort()) {
    const base = `countries/${dir}`;
    const profile = await load(`${base}/profile.yaml`, S.Profile);
    if (profile.code !== dir) throw new Error(`${base}: folder name and code differ`);
    const media = await load(`${base}/media.yaml`, S.Media);
    const facts = await load(`${base}/facts.yaml`, S.Facts);
    for (const fact of facts) {
      checkEntry(fact, fact.topic, `${base}/facts.yaml`);
      if (fact.status === 'reviewed' && !fact.source) {
        throw new Error(`${base}: reviewed fact ${fact.id} needs a source`);
      }
    }
    unique(facts.map((f) => f.id), `fact id in ${dir}`);

    const factIds = new Set(facts.map((f) => f.id));
    const questions = [];
    for (const file of await yamlNames(path.join(content, base, 'questions'))) {
      const rel = `${base}/questions/${file}`;
      const topic = file.replace('.yaml', '');
      for (const q of await load(rel, S.Questions)) {
        checkEntry(q, topic, rel);
        if (q.status === 'reviewed' && !q.source) {
          throw new Error(`${rel}: reviewed question ${q.slug} needs a source`);
        }
        if (q.factId && !factIds.has(q.factId)) {
          throw new Error(`${rel}: ${q.slug} points at unknown fact ${q.factId}`);
        }
        questions.push({ ...q, topic });
      }
    }
    sources.push({ profile, media, facts, questions });
  }

  const profiles = sources.map((s) => s.profile);
  const byCode = new Map(profiles.map((p) => [p.code, p]));
  for (const p of profiles) {
    for (const n of p.neighbours) {
      if (byCode.has(n) && !byCode.get(n).neighbours.includes(p.code)) {
        throw new Error(`${p.code} lists ${n} as a neighbour, but not the other way round`);
      }
    }
  }
  const atlas = await load('atlas.yaml', S.Atlas);
  unique(atlas.map((a) => a.code), 'code in atlas.yaml');
  for (const p of profiles) {
    const entry = atlas.find((a) => a.code === p.code);
    if (entry?.name !== p.name || entry.continent !== p.continent) {
      throw new Error(`atlas.yaml and countries/${p.code} disagree on the name or continent`);
    }
  }

  const countryId = (code) => stableId(`country:${code}`);
  const knownId = (code, file) => {
    if (!byCode.has(code)) throw new Error(`${file}: unknown country code ${code}`);
    return countryId(code);
  };

  // ─── turn them into published documents ──────────────────────────────────

  async function publishQuestion(q, code) {
    const { items, answer, imageUrl, explanation, source, factId, ...rest } = q;
    let { options, correctIndex } = q;
    if (q.type === 'put_in_order') {
      unique(items, `item in ${q.slug}`);
      options = shuffle(items, q.slug);
      correctIndex = encodeOrder(items.map((item) => options.indexOf(item)));
    } else if (q.type === 'map_tap') {
      knownId(answer, q.slug);
      options = [];
      correctIndex = encodeCountry(answer);
    } else if (correctIndex >= options.length) {
      throw new Error(`${q.slug}: correctIndex is out of range`);
    } else if (q.type === 'flag_match') {
      // The options are the flag images themselves.
      options = await Promise.all(options.map(image));
    }
    return {
      id: stableId(`question:${q.slug}`),
      countryId: countryId(code),
      ...rest,
      options,
      correctIndex,
      imageUrl: imageUrl ? await image(imageUrl) : null,
      explanation: explanation ?? null,
      source: source ?? null,
      factId: factId ?? null,
    };
  }

  const countryDocs = [];
  const slugs = [];
  for (const { profile, media, facts, questions } of sources) {
    const taken = new Set(questions.map((q) => q.slug));
    const generated = generate(profile, profiles, generators, taken).map((q) =>
      check(S.Question, stripTopic(q), `generated ${q.slug}`) && { tags: [], ...q },
    );
    const all = [...questions, ...generated];
    slugs.push(...all.map((q) => q.slug));
    const { culture, ...rest } = profile;
    const { landmarks, gallery, heroImageUrl, mapImageUrl, flagUrl } = media;

    countryDocs.push({
      country: {
        id: countryId(profile.code),
        ...rest,
        flagUrl: await image(flagUrl),
        heroImageUrl: await image(heroImageUrl),
        mapImageUrl: mapImageUrl ? await image(mapImageUrl) : null,
        facts: await Promise.all(
          facts
            .filter(publishable)
            .map(async (f) => (f.imageUrl ? { ...f, imageUrl: await image(f.imageUrl) } : f)),
        ),
        culture: {
          ...culture,
          landmarks: await Promise.all(
            landmarks.map(async (l) => ({ ...l, imageUrl: await image(l.imageUrl) })),
          ),
        },
        gallery: await Promise.all(
          gallery.map(async (g) => {
            const url = await image(g.url);
            const { author, license } = creditMap[g.url];
            return { ...g, url, credit: `${author} · ${license}` };
          }),
        ),
        isActive: true,
      },
      questions: await Promise.all(
        all.filter(publishable).map((q) => publishQuestion(q, profile.code)),
      ),
    });
  }
  unique(slugs, 'question slug');

  const achievements = (await load('achievements.yaml', S.Achievement.array())).map((a) => ({
    id: stableId(`achievement:${a.slug}`),
    iconUrl: null,
    ...a,
  }));
  unique(achievements.map((a) => a.slug), 'achievement slug');

  const paths = [];
  for (const { countryCodes, ...p } of await loadDir('paths', S.LearningPath)) {
    paths.push({
      id: stableId(`path:${p.slug}`),
      ...p,
      coverImageUrl: p.coverImageUrl ? await image(p.coverImageUrl) : null,
      countryIds: countryCodes.map((code) => knownId(code, `path ${p.slug}`)),
      // Nothing published here can be paywalled.
      isPremium: false,
    });
  }
  const collections = (await loadDir('collections', S.Collection)).map((c) => {
    c.countryCodes.forEach((code) => knownId(code, `collection ${c.slug}`));
    return c;
  });
  const themes = await loadDir('themes', S.Theme);
  for (const theme of themes) {
    for (const t of theme.topics ?? []) {
      if (!topics.has(t)) throw new Error(`theme ${theme.slug}: unknown topic "${t}"`);
    }
  }

  const places = [];
  for (const entry of atlas) {
    const own = profiles.find((p) => p.code === entry.code)?.areaKm2;
    if ((own === undefined) === (entry.areaKm2 === undefined)) {
      throw new Error(
        `${entry.code} needs one areaKm2: in its profile if it has a story, else in atlas.yaml`,
      );
    }
    places.push({
      ...entry,
      areaKm2: own ?? entry.areaKm2,
      flagUrl: await image(`flags/${entry.code.toLowerCase()}.svg`),
    });
  }

  const credits = [...used.keys()].sort().map((key) => ({
    image: used.get(key),
    author: creditMap[key].author,
    license: creditMap[key].license,
    sourceUrl: creditMap[key].sourceUrl,
  }));

  // ─── write ───────────────────────────────────────────────────────────────

  await rm(out, { recursive: true, force: true });
  await mkdir(path.join(out, 'countries'), { recursive: true });
  for (const key of used.keys()) {
    await cp(path.join(root, 'images', key), path.join(out, 'images', key));
  }

  /** Write a document and return its cache-busting path. */
  async function publish(name, data) {
    const body = JSON.stringify(data);
    await writeFile(path.join(out, name), body);
    return `${name}?v=${sha(body).slice(0, 10)}`;
  }

  const index = { atlas: places, taxonomy, achievements, paths, collections, themes, credits };
  const files = { index: await publish('index.json', index), countries: {} };
  for (const doc of countryDocs) {
    const { code } = doc.country;
    files.countries[code] = await publish(`countries/${code}.json`, doc);
  }
  const contentVersion = sha(JSON.stringify(files)).slice(0, 12);
  const head = { schemaVersion: 1, contentVersion };
  await writeFile(path.join(out, 'manifest.json'), JSON.stringify({ ...head, ...files }));
  await writeFile(path.join(out, 'credits.html'), creditsPage(credits));

  const snapshot = {
    ...head,
    files,
    ...index,
    countries: countryDocs.map((d) => d.country),
    questions: countryDocs.flatMap((d) => d.questions),
  };
  await mkdir(path.join(root, '.snapshot'), { recursive: true });
  await writeFile(path.join(root, '.snapshot', 'catalog.json'), JSON.stringify(snapshot));

  const drafts = sources
    .flatMap((s) => [...s.facts, ...s.questions])
    .filter((e) => e.status === 'draft').length;
  return { contentVersion, snapshot, images: used.size, drafts, publishDrafts: config.publishDrafts };
}

/** Generated questions carry `topic`, which authored files take from the filename. */
function stripTopic({ topic: _topic, ...q }) {
  return q;
}

function creditsPage(credits) {
  const esc = (s) =>
    s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const rows = credits
    .map(
      (c) =>
        `<li><a href="${esc(c.sourceUrl)}">${esc(c.image.split('?')[0].replace('images/countries/', ''))}</a> — ${esc(c.author)} — ${esc(c.license)}</li>`,
    )
    .join('\n');
  return `<!doctype html><meta charset="utf-8"><title>Credits</title>
<h1>Credits</h1><p>Population figures: <a href="https://data.worldbank.org/indicator/SP.POP.TOTL">World Bank</a>, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.</p><h2>Images</h2><p>Photos are resized and converted to WebP.</p><ul>\n${rows}\n</ul>\n`;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const r = await build(path.resolve(import.meta.dirname, '..'));
  console.log(
    `v${r.contentVersion}: ${r.snapshot.countries.length} countries, ${r.snapshot.questions.length} questions, ${r.images} images`,
  );
  console.log(
    `${r.drafts} hand-written entries are still draft (${r.publishDrafts ? 'published: publishDrafts is on' : 'left out'}).`,
  );
}
