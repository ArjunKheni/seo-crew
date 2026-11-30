# The agents

Permissions are an allowlist in [`src/agents/roles.ts`](../src/agents/roles.ts): each role has fixed job types, actions and data tools. Model sessions get **no action tools**, only data selected for their role, and must answer in a strict schema.

| Role | Jobs | Reads | Produces |
|---|---|---|---|
| `director` | `director_plan` | opportunities, analytics summary, incidents | up to five assignments |
| `research` | `research_brief` | verified facts, search evidence, site inventory | brief |
| `content` | `draft_page` | brief, facts, permitted assets, QA feedback | page draft |
| `designer` | `design_assets` | the draft | banner plan and preview (no model) |
| `technical` | `technical_review`, `availability_check`, `directives_check`, `weekly_crawl` | draft, pages, release history | findings |
| `qa` | `qa_review` | brief, original sources, draft, check results | PASS / REVISE / BLOCK |
| `release_runner` | `release` | approved revision | published and verified page (no model) |
| `analytics` | `analytics_daily`, `analytics_report` | imported datasets | digest, recommendations |
| `distribution` | `distribution_plan` | approved content | unsent drafts |

## Workflow

`queued → running → proposed → qa_pending → qa_passed → awaiting_approval → approved → releasing → released → verified`

Side states: `revise`, `blocked`, `failed`, `needs_attention`. Jobs that publish nothing end in `completed`.

| Rule | Enforced in |
|---|---|
| Role tools and actions are an allowlist | `src/agents/roles.ts`, `broker.ts` |
| Outputs are strict schemas | `src/agents/claude.ts`, `src/core/types.ts` |
| A changed draft voids QA and approval | `src/workflow/workflow.ts` |
| Code checks cannot be outvoted; a block is permanent for that content | `workflow.ts` |
| Approval is a signature over one revision, URL and expiry | `src/workflow/approvals.ts` |
| The release runner re-checks everything and reconciles before a second attempt | `src/release/runner.ts` |
| No live model job without a spend budget | `src/pipeline/models.ts` |

## Schedule

| When | Job |
|---|---|
| Every 15 minutes | priority URL availability |
| Hourly | robots.txt, sitemap, canonical and index directives |
| Daily | analytics import, digest, Director triage (at most weekly) |
| Weekly | rate-limited crawl and content decay |

## Prompts

Edit [`prompts/`](../prompts) to change how an agent writes. The gates are code and do not depend on the prompt.

## Limits

- The claim check is lexical and written for English. It does not catch every false sentence. In the demo, QA performs no semantic review; live QA adds a model, and you should still read the page.
- Pages are checked as static HTML: no browser rendering, Core Web Vitals, URL Inspection or rich-result validation.
- Drafts are text pages: headings, paragraphs, FAQs, links and one call to action.
- Technical SEO reports findings; it does not write patches.
