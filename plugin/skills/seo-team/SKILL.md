---
name: seo-team
description: Operate the SEO Crew agent pipeline - start research on a topic, run jobs, inspect drafts and QA results, check status and incidents. Use when the user wants the SEO agents to write or review a page, or asks what they are doing.
---

# Run the team

Work in the SEO Crew folder (`$SEO_CREW_HOME` or `~/seo-crew`). `npm run cli -- --help` lists every command.

| Goal | Command |
|---|---|
| What is ready | `npm run doctor`, `npm run cli -- status` |
| Start a topic | `npm run cli -- research "<topic>"` |
| Run queued jobs | `npm run cli -- worker --drain` |
| List jobs | `npm run cli -- jobs` |
| Read a draft and its QA | `npm run cli -- show <id>`, `npm run cli -- qa <id>` |
| Problems | `npm run cli -- incidents`, `npm run cli -- failures` |
| Stop everything | `npm run cli -- pause` |

Live model jobs cost money and run only with `liveModel` enabled and a spend budget. State the budget before running them.

Publishing is the owner's decision. Never run `approve`, `reject`, `sign` or `submit-approval`, never comment `/publish`, never click Publish and never read a private key. Show the draft and give the user the command to run themselves.
