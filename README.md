# wandolo-content

The content the Wandolo app reads, published to GitHub Pages. There is no server.

## Publish

1. Create an empty **public** repo named `wandolo-content` and push this folder.
2. In the repo: Settings → Pages → Source: **GitHub Actions**.

Every push to `main` validates and publishes `https://<owner>.github.io/wandolo-content/v1/`.

Before publishing, the workflow runs the app's own reader (from `wandolo-app`'s
`main`) on the build and stops if any entry would be skipped. Push `wandolo-app`
first. Releasing the app is separate: a content push never builds it.

## Layout

    content/
      config.yaml          publishDrafts: false before release
      atlas.yaml           all 195 countries: code, name, continent, area
      taxonomy.yaml        topics and tags
      countries/XX/        profile.yaml, media.yaml, facts.yaml, questions/<topic>.yaml
      generators.yaml      questions built from country data
      paths/  collections/  themes/  achievements.yaml

A question:

```yaml
- slug: ng-sokoto-founder      # never change: progress is stored against it
  type: multiple_choice        # true_false, flag_match, image_identify,
  difficulty: 4                # higher_lower, odd_one_out, put_in_order, map_tap
  status: draft                # reviewed needs a source
  question: Who led the jihad that created the Sokoto Caliphate?
  options: [Usman dan Fodio, Ahmadu Bello]
  correctIndex: 0
  explanation: …
  source: https://…
  factId: ng-his-1             # optional: the fact it tests
```

`put_in_order` takes `items:` in the correct order instead of options; `map_tap`
takes `answer: NG`. Difficulty 1–3 is the Standard level, 3–4 Hard, 4–5 Expert;
a level appears once a country has five questions for it.

## Add a country

Every country is already in `content/atlas.yaml`, with its flag; this adds its
story. Add `content/countries/XX/` with the four files. Capital, map, size, border and
ordering questions are generated. Images: put JPG or PNG files in
`originals/countries/xx/` (not committed), add their author and licence to
`originals/countries/xx/_credits.json`, then `npm run images`.

Check with `npm test && npm run build`.

## Rules that keep installed apps working

- Keep country codes and `slug`s unchanged.
- After the first app release, only add fields. A breaking change publishes `v2`
  and keeps `v1`.

## Licensing

Images keep their own licences; see `images/credits.json` (published as `v1/credits.html`).

## Sources

Use the first of these that covers the claim. Cite only a page you have read.

| Subject | Source |
|---|---|
| History, geography, culture | Britannica |
| World Heritage sites | UNESCO, whc.unesco.org |
| Nobel Prizes | nobelprize.org |
| Population, economy | World Bank |
| Country area | Wikidata, property P2046 (public domain) |
| Laws, currency, official names | The government or central bank |

Wikipedia is for finding things. Many older entries still cite it, and many cite
nothing: replace those as you mark them `reviewed`. Britannica and UNESCO refuse
automated requests, so open them in a browser.
