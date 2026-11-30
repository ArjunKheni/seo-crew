# Dashboards

Both are private. Neither is needed to run the agents.

## On your computer

```bash
npm run dashboard
```

```bash
npm run dashboard -- --demo
```

- Listens on `127.0.0.1` only. The printed address carries a random token; every data request and action needs it.
- Shows live activity, drafts, rankings, incidents and the skill counts.
- Run `npm run service` alongside it: the dashboard shows and decides, the service does the work.
- On a remote server, use an SSH tunnel: `ssh -L 8788:127.0.0.1:8788 you@server`. Do not expose the port.

## In your GitHub account

Requires the [GitHub CLI](https://cli.github.com), signed in by you (`gh auth login`). SEO Crew never sees your token.

```bash
npm run dashboard github
```

On first run it creates `<you>/<site.id>-seo-dashboard` as a **private** repository, then writes:

| Item | Content |
|---|---|
| `README.md` | drafts waiting, rankings, incidents, recent activity |
| `team.svg` | animated picture of the nine agents |
| one issue per draft | banner, description, full text |
| `previews/` | banner previews |

To keep it fresh, either run `npm run dashboard github -- --watch`, or set `"dashboard": { "github": { "enabled": true, ... } }` so `npm run service` does it. It updates only when something changes, every `intervalSeconds` (default 300). It is a recent snapshot, not a live feed.

Why not GitHub Pages: a Pages site is public even when the repository is private on most plans.

Safety: before every sync SEO Crew checks that the repository is private and carries its marker file, and writes nothing otherwise. **Never make it public**: its history holds unpublished drafts and search queries. To erase the data, delete the repository yourself. GitHub may email you about new issues; that follows your notification settings.

## Turning on publishing

Without this, both dashboards are view only.

1. Create a key outside the project:

```bash
npm run cli -- keygen --out ~/seo-crew-dashboard.pem
```

2. Add the printed entry to `approvers`, with `"id": "dashboard"`.
3. Set:

```json
"dashboard": { "approverId": "dashboard", "keyFile": "/home/you/seo-crew-dashboard.pem", "port": 8788,
  "github": { "enabled": true, "repo": "", "owners": [], "intervalSeconds": 300 } }
```

On GitHub, comment on a draft issue:

```
/publish 1a2b3c4d5e6f
/reject 1a2b3c4d5e6f the example is unclear
```

A comment counts only if it starts with the command, comes from an allowed user (`owners`, or the signed-in account), was never edited, and quotes the revision that is still current. It acts once, then SEO Crew replies. The service signs on your computer and the normal approval gate decides.

Trade-off: with publishing on, the agent host holds a key that can publish, and anyone who controls an allowed GitHub account can ask it to. Use two-factor sign-in. For the strongest setup, leave dashboard publishing off and sign approvals on another machine ([runbook](runbook.md#owner-approval)).
