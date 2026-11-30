# Troubleshooting

| Symptom | Fix |
|---|---|
| `Node.js 22.18 or newer is required` | install Node 22, or `export SEO_CREW_NODE=/path/to/node` |
| `ExperimentalWarning` about SQLite | harmless; `node:sqlite` is still marked experimental in Node 22 |
| `the starter site is not installed` | `npm ci --prefix starter-site` |
| Analytics shows `stale` in sample mode | the sample data has fixed dates; the demo and dry run use a matching clock |
| `model jobs are not schedulable` | `npm run doctor` names the missing setting |
| Jobs stay `queued` | no model configured, the system is paused, or no service/worker is running |
| `refusing to fetch … not an allowlisted https site` | set `site.url` to the final https address (check `www`) |
| Draft rejected for unsupported claims | add the true statement to your evidence, with its exact source words |
| `0 verified product claims` | each `excerpt` must appear word for word in its source file |
| `the website repository has uncommitted changes` | commit or discard changes in `repoDir` |
| `a post named … already exists` | the publisher only adds new posts |
| `this draft has no images yet` | check the design job: `npm run cli -- failures`, then `npm run cli -- retry <id>` |
| Dashboard says "open the address printed in your terminal" | use the full address including `#token` |
| `port 8788` in use | `npm run dashboard -- --port 8790` |
| GitHub: `is not private` or `was not created by SEO Crew` | intended; set `dashboard.github.repo` to a new name |
| GitHub: `not signed in` | `gh auth login` |
| `approval.refused: stale_revision` | the draft changed; read and approve the new revision |

Still stuck? Open an issue with `npm run doctor` output. **Remove your addresses and never paste keys.**
