<p align="center"><img src="assets/banner.svg" alt="SEO Crew: a nine-agent SEO team for your own website" width="100%"></p>

<p align="center">
  <a href="https://github.com/ArjunKheni/seo-crew/actions/workflows/ci.yml"><img src="https://github.com/ArjunKheni/seo-crew/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <img src="https://img.shields.io/badge/licence-MIT-2f6b4f" alt="MIT licence">
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022.18-2f6b4f" alt="Node 22.18 or newer">
</p>

**SEO Crew is an SEO agent team you run yourself: 9 agents and a 200-skill catalog.** It researches a topic, drafts a page from facts you can prove, reviews it independently, waits for your signed approval, then publishes it to your static site and checks what went live. It also watches your site for the problems that quietly remove pages from search.

> **Project status: early.** The whole workflow runs and is tested offline with scripted agents. Live model calls, real publishing pushes and real Google data have **not** been exercised yet. [Details](#what-is-tested-and-what-is-not).

## Try it in two minutes

You need [Node.js 22.18+](https://nodejs.org) and git. No account, no API key.

```bash
git clone https://github.com/ArjunKheni/seo-crew.git
cd seo-crew
./setup.sh
npm run dashboard -- --demo
```

Open the address it prints. You will watch the agents work on a fictional plant-care site, read the draft that passed review, and press **Publish** yourself.

<p align="center"><img src="assets/demo.gif" alt="Animation of the demo dashboard: agents take turns, a draft passes review, it is published with one click" width="820"><br><sub>The built-in demo, recorded: fictional product, scripted agents, simulated approval.</sub></p>

Check your own live site, read-only, still with no key:

```bash
npm run audit -- https://your-site.com
```

## The nine agents

| Agent | What it does | Uses a model |
|---|---|---|
| 🧭 **SEO Director** | Reads search opportunities and open problems, assigns the work | yes |
| 🔎 **Research & Strategy** | Writes the brief: intent, URL map, overlap risks, verified facts | yes |
| ✍️ **Content & On-Page** | Drafts the page and cites a verified fact for every product statement | yes |
| 🎨 **Design & Images** | Makes the article banner, social card, Pinterest image and thumbnail | no |
| 🛠️ **Technical SEO** | Uptime, robots, sitemap, canonicals, crawl, page checks | checks in code; model optional |
| 🛡️ **Independent QA Lead** | PASS, REVISE or BLOCK. Cannot edit the draft; code checks cannot be outvoted | yes, plus checks in code |
| 🚀 **Release Runner** | Publishes exactly the approved revision, then verifies it | no |
| 📈 **Analytics & Growth** | Imports Search Console and GA4; unknown is never shown as zero | import in code; reports use a model |
| 📣 **Distribution & Authority** | Drafts outreach. It has no way to send anything | yes |

In the demo, "model" agents are scripted. [How each one works →](docs/agents.md)

## How it works

<p align="center"><img src="assets/architecture.svg" alt="Architecture: your inputs feed agents on a SQLite queue; QA and your signed approval gate a deterministic release runner" width="100%"></p>

- **Facts only.** A product claim counts when its exact words appear in a source file you provided. Unsupported numbers, ratings, superlatives and testimonials are caught in code.
- **Nothing publishes by accident.** Publishing needs a QA pass *and* an Ed25519 signature over one exact revision. Agents have no action tools.
- **Safe to interrupt.** Durable queue, leases, retries, deduplication, spend limits, a pause switch and a release runner that reconciles before it ever tries twice.
- **Off by default.** Model calls, pushing, autopilot and dashboards each need a deliberate setting.

## Connect your own project

```bash
npm run init
npm run doctor
```

| Level | What you add | What you get |
|---|---|---|
| 1. Watch | your site address | audits, uptime, sitemap and index-directive alerts |
| 2. Measure | a read-only Google service account | rankings, opportunities, traffic-drop alerts |
| 3. Write | an Anthropic API key, a spend budget, your evidence files | briefs, drafts and QA reviews |
| 4. Publish | an approval key and your site repository | approved posts built, committed and (if you allow) pushed |

[Step-by-step guide →](docs/connect-your-project.md)

## Your private dashboard

Two dashboards, both private:

- **On your computer:** `npm run dashboard`. Live agent activity, drafts, rankings, incidents. Listens on `127.0.0.1` only and needs the token printed at start.
- **In your GitHub account:** `npm run dashboard github` creates a **private** repository using your own `gh` sign-in. Its README shows the animated team and your numbers; each draft becomes an issue you can answer with `/publish <code>`.

SEO Crew does not use GitHub Pages for your data, because a Pages site is public even for many private repositories. It refuses to write to a repository that is not private. [Dashboard guide →](docs/dashboard.md)

<p align="center"><img src="assets/github-dashboard-team.png" alt="The team picture shown at the top of the private GitHub dashboard" width="640"></p>

## Use the skills in Claude Code

Inside Claude Code, in any project:

```
/plugin marketplace add ArjunKheni/seo-crew
/plugin install seo-crew@seo-crew
```

You get four skills (`seo-page-review`, `seo-audit`, `seo-setup`, `seo-team`) and seven role subagents. [Plugin details →](plugin/README.md)

## Skill catalog, honestly counted

The agents draw on a catalog of **200** SEO capabilities. A listed skill is not necessarily a working one:

| Status | Count |
|---|---|
| Automated in code | 61 |
| Needs a live model (not exercised live yet) | 52 |
| Needs a person to supply evidence | 69 |
| Future connector, not built | 18 |

[See all 200 →](docs/skills.md)

## What is tested and what is not

| Tested offline | **Never exercised for real** |
|---|---|
| Whole workflow with scripted agents and synthetic data | Live Claude calls (tested with a stand-in only) |
| Approval, tamper, replay and crash-recovery cases | A real `git push` to a live website |
| Dry-run publish: starter site built and committed to a throwaway repository | Search Console and GA4 (mocked requests only) |
| Local dashboard, including publishing from it | Real Pexels photo downloads (stand-in only) |
| GitHub dashboard against a stand-in for GitHub | The GitHub dashboard against real GitHub |
| Claude Code plugin manifests validated | The plugin's skills in a real session |
| | Running as a macOS or Linux background service; Windows |

If you run one of the untested paths, please [open an issue](https://github.com/ArjunKheni/seo-crew/issues) with what happened. That is the most useful contribution right now.

## Please read before automating

Publishing many machine-written pages can be treated by Google as [scaled content abuse](https://developers.google.com/search/docs/essentials/spam-policies#scaled-content) and remove a whole site from search. Autopilot is off by default, starts at **one** page a day, and you should read what it publishes. Nothing here promises rankings or traffic.

## Documentation

[Connect your project](docs/connect-your-project.md) · [Configuration](docs/configuration.md) · [Agents](docs/agents.md) · [Dashboard](docs/dashboard.md) · [Publishing and autopilot](docs/publishing.md) · [Search Console](docs/search-console.md) · [Running it](docs/runbook.md) · [Troubleshooting](docs/troubleshooting.md) · [Security](SECURITY.md) · [Contributing](CONTRIBUTING.md)

## Licence

[MIT](LICENSE). Fonts used for banners (Fraunces, Inter) are installed from npm under the SIL Open Font License.

If SEO Crew is useful to you, a ⭐ helps other people find it.
