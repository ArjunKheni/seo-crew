# SEO Crew for Claude Code

SEO skills and role agents you can use inside any project.

```
/plugin marketplace add ArjunKheni/seo-crew
/plugin install seo-crew@seo-crew
```

| Skill | What it does | Needs the SEO Crew program |
|---|---|---|
| `seo-page-review` | Reviews one page for spam-policy risks, unsupported claims and on-page defects | no |
| `seo-audit` | Read-only technical check of a live site you own | yes |
| `seo-setup` | Installs SEO Crew and connects your site | yes |
| `seo-team` | Runs the agent pipeline and reports on it | yes |

It also adds seven read-only subagents: `seo-director`, `seo-research`, `seo-content`, `seo-technical`, `seo-qa`, `seo-analytics` and `seo-distribution`.

Used on their own, the subagents and `seo-page-review` are instructions to Claude. The enforced gates (independent QA record, signed approval, safe publisher) exist only in the [SEO Crew program](https://github.com/ArjunKheni/seo-crew). The design and release roles are plain code there, so they have no subagent.
