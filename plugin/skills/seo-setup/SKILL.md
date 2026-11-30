---
name: seo-setup
description: Install SEO Crew and connect the user's own website to it. Use when the user wants to set up SEO Crew, connect their project or site to the SEO agents, or get its dashboard.
---

# Set up SEO Crew

SEO Crew is a separate Node.js program (22.18 or newer, plus git). Keep it in its own folder, not inside the user's project.

1. Find it. Check `$SEO_CREW_HOME`, then `~/seo-crew`. If it is missing, ask before running `git clone https://github.com/ArjunKheni/seo-crew.git ~/seo-crew`.
2. In that folder run `./setup.sh`. It installs pinned npm packages and runs an offline demo. Report failures as they are.
3. Ask for the site address, product name, one-sentence description and call-to-action address. Then run `npm run init -- --url <url> --name "<name>" --description "<text>" --cta <url>`.
4. Run `npm run doctor` and explain each line that is not ready.
5. Help fill `config/evidence/`: copy only true statements from the user's own pages into the source files. Every claim's `excerpt` must appear word for word in its source. Never invent facts, ratings, reviews or user numbers.
6. Dashboard: `npm run dashboard` (this computer) or `npm run dashboard github` (creates a PRIVATE repository in the user's GitHub account; ask first).

Rules:
- Never ask for, read or write API keys, tokens or service-account contents. The user puts keys in `.env` themselves.
- Leave `autopilot.enabled`, `release.website.push` and `liveModel.enabled` off unless the user asks for that specific one, after you have told them what it does and costs.
