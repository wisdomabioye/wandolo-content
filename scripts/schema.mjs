// What authors must supply. The app's own reader is in wandolo-app
// (packages/shared/src/schemas/catalog.ts). Once an app release is in the wild,
// only add fields; a breaking change publishes `v2` alongside `v1`.
import { z } from 'zod';

const text = z.string().min(1);
const slug = z.string().regex(/^[a-z0-9_-]+$/);
const code = z.string().regex(/^[A-Z]{2}$/);
const status = z.enum(['draft', 'reviewed']);
const difficulty = z.number().int().min(1).max(5);
const source = z.string().url();
const continent = z.enum([
  'Africa', 'Asia', 'Europe', 'North America', 'South America', 'Oceania', 'Antarctica',
]);

export const CHOICE_TYPES = [
  'multiple_choice', 'true_false', 'flag_match', 'image_identify', 'higher_lower', 'odd_one_out',
];
export const QUESTION_TYPES = [...CHOICE_TYPES, 'put_in_order', 'map_tap'];

export const Config = z.object({ publishDrafts: z.boolean() }).strict();

export const Taxonomy = z
  .object({
    topics: z.array(z.object({ slug, title: text }).strict()).min(1),
    tags: z.array(slug),
  })
  .strict();

export const Profile = z
  .object({
    code,
    code3: z.string().regex(/^[A-Z]{3}$/),
    name: text,
    officialName: text,
    tagline: text,
    continent,
    region: text,
    capital: text,
    population: z.number().int().positive(),
    areaKm2: z.number().positive(),
    difficultyLevel: z.number().int().min(1).max(3),
    coordinates: z
      .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) })
      .strict(),
    /** ISO codes of countries sharing a land border; they needn't be in the catalog. */
    neighbours: z.array(code),
    languages: z.array(text).min(1),
    currencies: z.array(z.object({ code: text, name: text, symbol: text }).strict()).min(1),
    timezones: z.array(text).min(1),
    whyVisit: z.array(text).min(2).max(3),
    etiquetteTip: text,
    culture: z
      .object({
        cuisine: z.array(text).min(2),
        traditions: z.array(text).min(2),
        music: z.array(text).min(2),
      })
      .strict(),
  })
  .strict();

/** A country's place on the globe; it needn't have a story yet. */
export const Atlas = z
  .array(
    z
      .object({ code, name: text, continent, areaKm2: z.number().positive().optional() })
      .strict(),
  )
  .min(1);

export const Media = z
  .object({
    flagUrl: text,
    heroImageUrl: text,
    mapImageUrl: text.optional(),
    landmarks: z
      .array(z.object({ name: text, description: text, imageUrl: text }).strict())
      .min(2),
    // Credits come from images/credits.json, so they can't disagree with it.
    gallery: z.array(z.object({ url: text, caption: text }).strict()).min(8).max(9),
  })
  .strict();

export const Fact = z
  .object({
    id: text,
    topic: slug,
    tags: z.array(slug).default([]),
    status,
    title: text,
    content: text,
    source: source.optional(),
    imageUrl: text.optional(),
  })
  .strict();
export const Facts = z.array(Fact).min(4);

const common = {
  slug,
  difficulty,
  status,
  tags: z.array(slug).default([]),
  question: text,
  explanation: text.optional(),
  imageUrl: text.optional(),
  source: source.optional(),
  /** The fact this question tests. */
  factId: text.optional(),
  isActive: z.boolean().default(true),
};

export const Question = z.discriminatedUnion('type', [
  ...CHOICE_TYPES.map((type) =>
    z
      .object({
        ...common,
        type: z.literal(type),
        options: z.array(text).min(2).max(6),
        correctIndex: z.number().int().min(0),
      })
      .strict(),
  ),
  z
    .object({
      ...common,
      type: z.literal('put_in_order'),
      /** Written in the correct order; the build shuffles them. */
      items: z.array(text).min(3).max(6),
    })
    .strict(),
  z.object({ ...common, type: z.literal('map_tap'), answer: code }).strict(),
]);
export const Questions = z.array(Question).min(1);

export const Achievement = z
  .object({
    slug,
    title: text,
    description: text,
    category: text,
    tier: text,
    xpReward: z.number().int().min(0),
    criteria: z.object({ type: text }).passthrough(),
    isSecret: z.boolean(),
    sortOrder: z.number().int(),
    iconUrl: text.optional(),
  })
  .strict();

export const LearningPath = z
  .object({
    slug,
    title: text,
    description: text,
    countryCodes: z.array(code).min(1),
    estimatedMinutes: z.number().int().min(0),
    difficulty: z.enum(['beginner', 'intermediate', 'advanced']),
    coverImageUrl: text.optional(),
    isActive: z.boolean(),
    sortOrder: z.number().int(),
  })
  .strict();

export const Collection = z
  .object({
    slug,
    title: text,
    description: text,
    countryCodes: z.array(code).min(2),
    sortOrder: z.number().int(),
  })
  .strict();

/** A weekly theme narrows the question pool; no filter means everything. */
export const Theme = z
  .object({
    slug,
    title: text,
    topics: z.array(slug).optional(),
    types: z.array(z.enum(QUESTION_TYPES)).optional(),
    tags: z.array(slug).optional(),
  })
  .strict();

export const Generators = z.array(
  z
    .object({
      kind: z.enum([
        'capital', 'map_tap', 'more_people', 'larger_area', 'not_a_neighbour', 'order_by_population',
      ]),
      difficulty: difficulty.optional(),
      status,
    })
    .strict(),
);
