# Configuration

Which file is used: `--config <file>`, else `$SEO_CREW_CONFIG`, else `config/config.local.json`, else the offline sample `config/config.fixture.json`. `config/config.example.json` is the template. Unknown fields are rejected. **No key or password belongs in a config file**; keys go in `.env`.

| Setting | Meaning |
|---|---|
| `mode` | `fixture` (offline samples) or `live` |
| `dataDir` | database, alerts and simulator output |
| `site.id` | short id; also names the GitHub dashboard repository |
| `site.name`, `site.description` | given to the agents |
| `site.url` | https address, no trailing slash |
| `site.priorityPaths` | pages checked for availability and directives |
| `site.mirrorUrls` | other hosts serving the same pages (flagged if they compete) |
| `site.brandTerms` | separates branded from nonbranded searches; marks product statements |
| `site.ctaUrls` | the only places a call to action may point |
| `site.contentPrefix` | new pages are published under this path, e.g. `/blog/` |
| `site.category` | label on banners and posts |
| `productEvidenceFile` | verified facts, see [connect](connect-your-project.md) |
| `analytics.*` | [Search Console and GA4](search-console.md) |
| `liveModel.*` | model, lifetime budget, per-job and per-day limits |
| `worker.*` | concurrency, leases, timeouts, retries, revision limit |
| `schedule.*` | daily hour (UTC), alert threshold, crawl size and delay |
| `approvers[]` | `{id, publicKeyPem, simulated}`; whose signatures can publish |
| `approvalTtlHours` | how long a signed approval lasts |
| `release.target` | `disabled`, `simulator` or `website` |
| `release.website.*` | [publishing](publishing.md) |
| `autopilot.*` | optional; [publishing](publishing.md#autopilot) |
| `dashboard.*` | optional; [dashboard](dashboard.md) |
| `alerts.webhookUrlEnv` | name of an environment variable holding a webhook URL |
| `health.host`, `health.port` | `GET /healthz` of the service |

## Environment (`.env`)

| Variable | Used for |
|---|---|
| `ANTHROPIC_API_KEY` | live model calls |
| `PEXELS_API_KEY` | photo banners only |
| `ALERT_WEBHOOK_URL` | if named in `alerts.webhookUrlEnv` |
| `SEO_CREW_CONFIG` | default config file |
| `SEO_CREW_NODE` | path to Node 22 if your default is older (set in the shell, not `.env`) |

Values already set in your shell win over `.env`.
