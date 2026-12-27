// Questions built from country data, so every new country gets them for free.
// Choices are picked by hashing, so the same content always gives the same build.
import { createHash } from 'node:crypto';

const hash = (s) => createHash('sha256').update(s).digest('hex');
/** A deterministic shuffle. */
export const shuffle = (items, seed, key = (x) => x) =>
  [...items].sort((a, b) => hash(`${seed}:${key(a)}`).localeCompare(hash(`${seed}:${key(b)}`)));

const WITH_ARTICLE = new Set(['AE', 'GB', 'NL', 'PH', 'US']);
const named = (c) => (WITH_ARTICLE.has(c.code) ? `the ${c.name}` : c.name);
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const RENAMED = { MM: 'Myanmar', PS: 'Palestine', VA: 'Vatican City' };

const millions = (n) => `${Math.round(n / 1e6).toLocaleString('en-US')} million`;
const km2 = (n) => `${Math.round(n / 1000) * 1000}`.replace(/\B(?=(\d{3})+$)/g, ',');
const ratio = (a, b) => Math.max(a, b) / Math.min(a, b);

function compare(c, all, slug, field, question, describe) {
  const other = shuffle(
    all.filter((o) => o.code !== c.code && ratio(o[field], c[field]) >= 1.5),
    slug,
    (o) => o.code,
  )[0];
  if (!other) return null;
  const options = shuffle([c, other], `${slug}:options`, (o) => o.code);
  const [bigger, smaller] = c[field] > other[field] ? [c, other] : [other, c];
  return {
    type: 'higher_lower',
    difficulty: ratio(c[field], other[field]) < 3 ? 4 : 2,
    question,
    options: options.map((o) => o.name),
    correctIndex: options.indexOf(bigger),
    explanation: `${describe(bigger)}; ${describe(smaller)}.`,
  };
}

const builders = {
  capital(c, all, slug) {
    const others = shuffle(
      all.filter((o) => o.code !== c.code),
      slug,
      (o) => o.code,
    )
      .sort((a, b) => Number(b.continent === c.continent) - Number(a.continent === c.continent))
      .slice(0, 3);
    if (others.length < 3) return null;
    const options = shuffle([c, ...others], `${slug}:options`, (o) => o.code);
    return {
      type: 'multiple_choice',
      topic: 'geography',
      tags: ['capitals'],
      question: `What is the capital of ${named(c)}?`,
      options: options.map((o) => o.capital),
      correctIndex: options.indexOf(c),
    };
  },
  map_tap(c) {
    return {
      type: 'map_tap',
      topic: 'geography',
      tags: ['maps'],
      question: `Tap ${named(c)} on the map.`,
      answer: c.code,
    };
  },
  more_people(c, all, slug) {
    const q = compare(c, all, slug, 'population', 'Which has more people?', (x) =>
      `${x.name} has about ${millions(x.population)} people`,
    );
    return q && { ...q, topic: 'geography', tags: ['size'] };
  },
  larger_area(c, all, slug) {
    const q = compare(c, all, slug, 'areaKm2', 'Which country is larger by area?', (x) =>
      `${x.name} covers about ${km2(x.areaKm2)} km²`,
    );
    return q && { ...q, topic: 'geography', tags: ['size'] };
  },
  not_a_neighbour(c, all, slug) {
    if (c.neighbours.length < 3) return null;
    const outsiders = shuffle(
      all.filter((o) => o.code !== c.code && !c.neighbours.includes(o.code)),
      slug,
      (o) => o.code,
    ).sort((a, b) => Number(b.continent === c.continent) - Number(a.continent === c.continent));
    const outsider = outsiders[0];
    if (!outsider) return null;
    const names = shuffle(c.neighbours, slug)
      .slice(0, 3)
      .map((n) => RENAMED[n] ?? regionNames.of(n));
    const options = shuffle([outsider.name, ...names], `${slug}:options`);
    return {
      type: 'odd_one_out',
      topic: 'geography',
      tags: ['borders'],
      question: `Which of these does NOT share a land border with ${named(c)}?`,
      options,
      correctIndex: options.indexOf(outsider.name),
    };
  },
  order_by_population(c, all, slug) {
    const picked = [c];
    for (const o of shuffle(all, slug, (x) => x.code)) {
      if (picked.length === 4) break;
      if (picked.every((p) => ratio(p.population, o.population) >= 1.25)) picked.push(o);
    }
    if (picked.length < 4) return null;
    picked.sort((a, b) => b.population - a.population);
    return {
      type: 'put_in_order',
      topic: 'geography',
      tags: ['size'],
      question: 'Put these countries in order of population, largest first.',
      items: picked.map((p) => p.name),
      explanation: picked.map((p) => `${p.name}: ${millions(p.population)}`).join(' · '),
    };
  },
};

const SLUGS = {
  capital: 'capital',
  map_tap: 'find-on-map',
  more_people: 'more-people',
  larger_area: 'larger-area',
  not_a_neighbour: 'not-a-neighbour',
  order_by_population: 'population-order',
};

/** Authored-shape questions for one country, skipping slugs already written. */
export function generate(country, all, generators, taken) {
  return generators.flatMap(({ kind, difficulty, status }) => {
    const slug = `${country.code.toLowerCase()}-${SLUGS[kind]}`;
    if (taken.has(slug)) return [];
    const q = builders[kind](country, all, slug);
    if (!q) return [];
    return [{ slug, status, isActive: true, ...q, difficulty: difficulty ?? q.difficulty ?? 1 }];
  });
}
