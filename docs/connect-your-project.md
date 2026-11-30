# Connect your own project

Do the levels in order and stop wherever you like. Run `npm run doctor` after each change: it shows every adapter as `live`, `fixture` or `disabled` with what is missing.

## 0. Create your config

```bash
npm run init
```

Or without questions:

```bash
npm run init -- --url https://your-site.com --name "Your Product" --description "What it is and who it is for." --cta https://your-site.com/signup
```

This writes, all ignored by git:

| File | Purpose |
|---|---|
| `config/config.local.json` | your settings; used automatically from now on |
| `config/evidence/` | facts about your product |
| `config/topics.local.txt` | topics for autopilot |

## 1. Watch your site (no key)

Set `site.priorityPaths` to the pages that matter, then:

```bash
npm run audit
npm run service
```

The service checks availability every 15 minutes, robots/sitemap/canonicals hourly and crawls weekly. It only reads your site. Redirects to another host are refused, so use your final address (with or without `www`).

## 2. Add search data (optional)

Follow [Search Console and GA4](search-console.md).

## 3. Let the agents write

Writing needs a model. This costs money.

1. Put real text from your own pages into `config/evidence/sources/*.txt`. In `evidence.json`, add one claim per fact; `excerpt` must appear word for word in its source. See `fixtures/product/evidence.json` for an example.
2. `cp .env.example .env` and put your key after `ANTHROPIC_API_KEY=` yourself.
3. In your config:

```json
"liveModel": { "enabled": true, "model": "<a Claude model id>", "spendBudgetUsd": 2, "perJobMaxUsd": 0.5, "maxJobsPerDay": 10, "maxTurns": 4 }
```

4. First run, with `release.target` still `"disabled"`:

```bash
npm run cli -- research "your topic"
npm run cli -- worker --drain
npm run cli -- jobs
```

`spendBudgetUsd` is a lifetime total for the database. The figure SEO Crew records is the SDK's estimate, not a bill, so also set a limit in your provider's console. Live model calls have not been exercised by this project yet: start small and read the output.

## 4. Publish

Follow [publishing](publishing.md).

## Use it for several sites

One config file and `dataDir` per site:

```bash
npm run cli -- status --config config/second-site.local.json
```

Name extra configs `config/<name>.local.json`; git ignores them.
