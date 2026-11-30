# Publishing

Publishing writes a Markdown post into your site source, links it from two related older posts, runs your build, copies the output into a clone of your publishing repository and commits. With `push: false` (default) nothing leaves your computer.

## Rehearse first

```bash
npm run dry-run
```

This publishes the sample post into a throwaway repository under `data/dry-run/`.

## Settings

```json
"release": {
  "target": "website",
  "website": {
    "sourceDir": "/path/to/your/site-source",
    "repoDir": "/path/to/clone-of-publishing-repo",
    "contentDir": "content/posts",
    "outputDir": "dist",
    "buildCommand": ["node", "build.mjs"],
    "images": "typographic",
    "imageSearchContext": "",
    "push": false,
    "liveWaitSeconds": 600
  }
}
```

The publishing clone must be clean, have a commit identity and, for pushing, be able to `git push` (for GitHub Pages, your `<you>.github.io` or project Pages repository). The build runs with only `PATH`, `HOME` and `SITE_URL`: no keys reach it.

## Option A: use the starter site

Copy `starter-site/` to your own folder, edit `site.json`, `content/` and `src/styles.css`, run `npm install` there, and point `sourceDir` at it. Delete the sample posts. For a GitHub **project** page, set `site.url` to `https://you.github.io/repo`; links are adjusted automatically. Match `postsPath` in `site.json` with `site.contentPrefix`.

## Option B: use your own generator

Works with generators that read Markdown with YAML front matter (Astro, Eleventy, Hugo, Jekyll, your own). SEO Crew writes `<contentDir>/<slug>.md` with `title`, `seoTitle`, `description`, `date`, `category`, `related`, `revision`, `cta`, `faq` and (if images are on) `art`.

Your template **must** output, for the live check to pass:

| Requirement | Example |
|---|---|
| the page at `<contentPrefix><slug>/` | `/blog/my-post/index.html` |
| the revision | `<meta name="seo-crew-revision" content="{{ revision }}">` |
| one canonical equal to the full URL | `<link rel="canonical" href="…">` |
| indexable | no `noindex` |
| the tracked call to action | `<a href="{{ cta.href }}" data-track="{{ cta.trackingId }}">` |

Set `images` to `"off"` unless your site provides `src/art.mjs` with the same `--preview` command as the starter site. Front matter names or filename rules that differ (for example Jekyll's dated filenames) need a small change in `src/release/website.ts`. Only the starter site has been tested.

Posts are written into your site source: **commit them there**, or a later build from an older copy drops them.

## Images

| `images` | Result |
|---|---|
| `typographic` (default) | headline on flat colour; no photos, key or network |
| `photos` | photo layouts from [Pexels](https://www.pexels.com/license/) (your `PEXELS_API_KEY`) or your own `.jpg` files in `art-library/` (lowercase names, 1200px+ on the short side). A draft without enough unused photos cannot publish |
| `off` | no images |

Photo search results are not reviewed by a person under autopilot. Real Pexels downloads have not been exercised.

## Approving

See [owner approval](runbook.md#owner-approval) or [dashboard publishing](dashboard.md#turning-on-publishing). First publish with `push: false`, read the commit, then enable `push`.

If a live check fails, an incident opens and the release record keeps the previous content. There is no automatic rollback: revert the commit, then investigate.

## Autopilot

**Off by default.** It approves drafts that passed QA, up to `perDay`, without you.

> Google may treat many machine-written pages as [scaled content abuse](https://developers.google.com/search/docs/essentials/spam-policies#scaled-content), which can remove your whole site from search. Start at 1 a day or fewer pages than you can read. Stop if Search Console shows pages left unindexed or impressions falling.

1. `npm run cli -- keygen --out <outside the project>/autopilot.pem`, add the entry to `approvers` with `"id": "autopilot"`.
2. Add your own topics to `config/topics.local.txt`.
3. Set `"autopilot": { "enabled": true, "perDay": 1, "minWords": 600, "maxBlocksPerDay": 3, "topicsFile": "config/topics.local.txt", "approverId": "autopilot", "keyFile": "…" }`.
4. `npm run service`. Stop any time with `npm run cli -- pause`.

It holds when paused, when a critical incident is open, after `maxBlocksPerDay` QA blocks, for drafts under `minWords`, without a model budget, and for a real push unless a live model reviewed the draft. `perDay` cannot exceed 5. It never rewrites older posts beyond their related links.
