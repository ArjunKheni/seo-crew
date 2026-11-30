# Skill catalog

200 capabilities. **Being listed does not mean it works**: check the status. This file is generated from `skills/catalog.source.txt` by `npm run catalog`.

| Status | Count | Meaning |
|---|---|---|
| automated | 61 | Done by code in this repository |
| model_assisted | 52 | Needs a live model. Not exercised live yet |
| manual_evidence | 69 | Needs a person to gather or confirm evidence |
| future_connector | 18 | Not built |

| ID | Skill | Owner | Status | Output | Verified by |
|---|---|---|---|---|---|
| 001 | Segment audiences | research | model_assisted | audience segment notes | each segment cites a source |
| 002 | Interview users | research | manual_evidence | interview notes with consent | notes and consent record exist |
| 003 | Map customer journeys | research | model_assisted | journey map | each stage cites evidence or is marked assumption |
| 004 | Identify jobs to be done | research | model_assisted | job statements | statements trace to claims or questions |
| 005 | Mine reviews and support themes | research | manual_evidence | theme list with counts | themes link to real exported items |
| 006 | Translate features into search problems | research | model_assisted | problem-to-feature table | every feature is a verified claim |
| 007 | Select markets and devices | research | manual_evidence | market and device selection | selection cites imported data or owner decision |
| 008 | Estimate topic value | research | model_assisted | value estimate with uncertainty | range and basis are stated |
| 009 | Establish baselines | research, analytics | automated | baseline table | only fresh complete data is used, else unknown |
| 010 | Prioritize impact, effort, evidence, and risk | director, research | model_assisted | ranked job list | each job has priority and acceptance checks |
| 011 | Generate seeds | research | model_assisted | seed term list | seeds relate to verified features |
| 012 | Expand variants | research | model_assisted | variant list | variants are marked unvalidated until sourced |
| 013 | Find long-tail demand | research | model_assisted | long-tail list | each term appears in an import with its range |
| 014 | Separate branded and nonbranded terms | analytics, research | automated | branded and nonbranded split | classification uses configured brand terms |
| 015 | Estimate volume with uncertainty | research | future_connector | volume ranges | source, date and range recorded |
| 016 | Analyze trends and seasonality | research, analytics | manual_evidence | seasonality notes | at least one prior comparable period |
| 017 | Mine high-impression queries | analytics, research | automated | opportunity list | computed from a fresh complete import |
| 018 | Cluster by intent | research | model_assisted | intent clusters | every query is in exactly one cluster |
| 019 | Map keywords to URLs | research | model_assisted | keyword-to-URL map | no cluster maps to two competing URLs |
| 020 | Maintain a sourced keyword inventory | research | manual_evidence | keyword inventory | each row has source and retrieval date |
| 021 | Classify intent | research | model_assisted | intent statement | labelled validated only with result evidence |
| 022 | Inspect result formats | research | manual_evidence | format notes | observation date and market recorded |
| 023 | Resolve mixed intent | research | manual_evidence | intent decision | decision cites observations |
| 024 | Identify search competitors | research | manual_evidence | competitor list | from permitted or manual sources only |
| 025 | Compare competing pages | research | manual_evidence | comparison table | each cell cites a captured page |
| 026 | Find original content opportunities | research | model_assisted | original-evidence ideas | each idea names the evidence it needs |
| 027 | Assess ranking feasibility | research | manual_evidence | feasibility rating | rating states confidence and gaps |
| 028 | Assess search features | research | manual_evidence | search-feature notes | eligibility checked against official docs |
| 029 | Compare markets and devices | research, analytics | manual_evidence | segment comparison | segments come from imports |
| 030 | Write competitive briefs | research | manual_evidence | competitive brief | claims cite captures |
| 031 | Design site architecture | research, technical | manual_evidence | architecture proposal | every URL has one parent topic |
| 032 | Choose stable URL patterns | technical, research | model_assisted | URL pattern decision | new paths are lowercase, stable and in scope |
| 033 | Design topic hubs | research | manual_evidence | hub plan | each hub lists supporting pages |
| 034 | Audit navigation depth | technical | future_connector | click-depth report | depth computed from crawled links |
| 035 | Find orphan pages | technical | automated | orphan list | URLs in sitemap with no crawled inlink |
| 036 | Find overlapping intent | research | automated | overlap risks | title overlap is checked in code and risks are listed |
| 037 | Decide merge or reposition actions | research | model_assisted | merge or reposition decision | decision recorded in the URL map |
| 038 | Plan contextual links | research, content | model_assisted | link plan | targets exist in the inventory |
| 039 | Design breadcrumbs | technical | manual_evidence | breadcrumb spec | matches visible navigation |
| 040 | Verify priority-page links | technical | automated | link check result | candidate internal links resolve in the inventory |
| 041 | Configure Search Console properties | technical | manual_evidence | verified property | owner confirms verification |
| 042 | Run scoped crawls | technical | automated | crawl report | only allowlisted origin, rate limited |
| 043 | Diagnose robots.txt | technical | automated | robots findings | site-wide disallow and changes are flagged |
| 044 | Inspect robots tags and headers | technical | automated | index directive findings | noindex in meta or header is flagged |
| 045 | Validate sitemaps | technical | automated | sitemap findings | status, URL scope and lastmod format checked |
| 046 | Use URL Inspection | technical | future_connector | inspection results | results stored with date |
| 047 | Triage indexing exclusions | technical | manual_evidence | exclusion triage | each reason has an action or acceptance |
| 048 | Detect soft 404s and server errors | technical | automated | error list | non-200 and missing-page headings flagged |
| 049 | Analyze crawl logs | technical | future_connector | crawl log summary | log source and range recorded |
| 050 | Audit parameter and internal-search URLs | technical | manual_evidence | parameter policy | crawler excludes query URLs; policy reviewed by a person |
| 051 | Select canonical URLs | technical | automated | canonical decision | candidate canonical equals site URL plus path |
| 052 | Detect conflicting signals | technical | automated | conflict findings | canonical mismatch and duplicate hosts flagged |
| 053 | Map redirects | technical | manual_evidence | redirect map | each old URL has one permanent target |
| 054 | Handle retired pages | technical | manual_evidence | retirement plan | status code and replacement chosen per page |
| 055 | Normalize URL variants | technical | manual_evidence | normalization plan | variants checked for redirect or canonical |
| 056 | Compare raw and rendered HTML | technical | future_connector | difference report | rendered capture attached |
| 057 | Diagnose JavaScript discoverability | technical | future_connector | discoverability findings | links and content present without script |
| 058 | Audit pagination | technical | manual_evidence | pagination findings | each page is reachable and self-canonical |
| 059 | Plan migrations | technical | manual_evidence | migration plan | rollback and redirect map included |
| 060 | Verify migrations | technical | manual_evidence | migration verification | all mapped URLs checked live |
| 061 | Read lab and field data | technical, analytics | future_connector | performance snapshot | source and date recorded; never estimated |
| 062 | Diagnose LCP | technical | future_connector | LCP findings | measured element and value attached |
| 063 | Diagnose INP | technical | future_connector | INP findings | field measurement attached |
| 064 | Diagnose CLS | technical | future_connector | CLS findings | measured shifts attached |
| 065 | Audit server and cache performance | technical | manual_evidence | cache findings | timings recorded with date |
| 066 | Optimize image delivery | technical | manual_evidence | image recommendations | sizes and formats measured |
| 067 | Audit scripts and fonts | technical | manual_evidence | resource findings | resource list attached |
| 068 | Test mobile layouts | technical, qa | manual_evidence | mobile test result | screenshots at phone width |
| 069 | Check accessibility | technical, qa | automated | accessibility findings | alt text and link wording checked in code; rest manual |
| 070 | Detect release regressions | technical | automated | regression result | live checks run after every release |
| 071 | Write content briefs | research | model_assisted | brief | brief validates against its schema |
| 072 | Set page objectives | research, content | model_assisted | page objective | objective names reader and action |
| 073 | Select formats | research, content | model_assisted | format choice | choice cites intent evidence |
| 074 | Plan editorial calendars | content | manual_evidence | calendar | owner approves dates |
| 075 | Specify original evidence | research, content | automated | original evidence spec | candidate must carry a backed original element |
| 076 | Define reader questions | research | model_assisted | reader questions | at least one question in the brief |
| 077 | Set citation requirements | research, qa | automated | citation rules | every product sentence needs a verified claim |
| 078 | Write outlines | content | model_assisted | outline | covers reader questions |
| 079 | Prioritize creation versus refresh | research, content | model_assisted | create or refresh decision | URL map records create, improve or keep |
| 080 | Assign owners and review dates | director, content | manual_evidence | owner and review date list | every page has both |
| 081 | Write titles | content | model_assisted | title | length limit and overlap checked in code |
| 082 | Write meta descriptions | content | model_assisted | meta description | length and claims checked in code |
| 083 | Structure headings | content | model_assisted | heading structure | exactly one h1 |
| 084 | Answer intent early | content | automated | answer block | first block is the answer |
| 085 | Use relevant terminology | content | automated | draft using terms | required terms present |
| 086 | Write actionable examples | content | model_assisted | worked example | example cites known evidence |
| 087 | Place contextual links | content | model_assisted | links in draft | internal links resolve |
| 088 | Match CTAs to intent | content | model_assisted | CTA specification | CTA goes to a configured store URL with tracking id |
| 089 | Write evidence-based FAQs | content | model_assisted | FAQ blocks | answers cite claims; markup matches visible text |
| 090 | Verify rendered on-page elements | content, technical | automated | on-page check result | rendered title, h1, canonical and robots checked |
| 091 | Fact-check claims | qa, content | automated | claim verdicts | unsupported statements are flagged |
| 092 | Verify citations | qa | automated | citation verdicts | excerpt found verbatim in the source |
| 093 | Attribute contributors | content | manual_evidence | attribution block | contributors confirm |
| 094 | Document firsthand testing | content | manual_evidence | testing notes | record has date, device and tester |
| 095 | Detect duplication | qa, technical | automated | similarity result | phrase overlap threshold enforced |
| 096 | Verify asset permissions | qa | automated | permission verdict | every asset matches a permission record |
| 097 | Verify reviews and disclosures | qa | automated | review verdict | testimonials need consent records; review markup blocked |
| 098 | Refresh stale details | content | manual_evidence | refresh draft | facts re-verified against sources |
| 099 | Diagnose content decay | analytics, content | manual_evidence | decay report | both periods fresh and complete |
| 100 | Verify dates | qa, content | manual_evidence | date verdict | dates change only with substantive edits |
| 101 | Choose relevant schema | technical | model_assisted | schema choice | type matches page content |
| 102 | Check Google eligibility | technical | manual_evidence | eligibility note | cites the official page and date checked |
| 103 | Implement JSON-LD | technical, content | model_assisted | JSON-LD | parses and has context and type |
| 104 | Match visible content | technical, qa | automated | match verdict | headline and FAQ text are visible |
| 105 | Connect entities | technical | manual_evidence | entity graph | identifiers are real and consistent |
| 106 | Verify breadcrumb markup | technical | manual_evidence | breadcrumb verdict | matches visible breadcrumbs |
| 107 | Evaluate app and video markup | technical | manual_evidence | markup recommendation | no ratings without a verified source |
| 108 | Validate rich results | technical | future_connector | rich results report | official validator output attached |
| 109 | Monitor enhancements | technical, analytics | future_connector | enhancement status | report date recorded |
| 110 | Diagnose search snippets | technical, analytics | manual_evidence | snippet notes | observations dated |
| 111 | Produce original visuals | content | manual_evidence | original images | creator and permission recorded |
| 112 | Organize media files | content | manual_evidence | file naming and folders | paths match permission records |
| 113 | Write alt text | content | model_assisted | alt text | present and not stuffed |
| 114 | Provide captions and context | content | model_assisted | captions | captions describe the image truthfully |
| 115 | Verify image crawlability | technical | manual_evidence | crawlability result | URLs fetch and are not disallowed |
| 116 | Prepare video metadata | content | manual_evidence | video metadata | matches the video |
| 117 | Add transcripts | content | manual_evidence | transcript | reviewed against audio |
| 118 | Evaluate dedicated video pages | content, technical | manual_evidence | page decision | decision cites intent |
| 119 | Check video discovery | technical | future_connector | discovery result | Search Console video report attached |
| 120 | Measure visual-search traffic | analytics | future_connector | visual search report | filtered by search type |
| 121 | Build feature pages | content, research | model_assisted | feature page draft | passes all candidate checks |
| 122 | Write fair comparisons | content | manual_evidence | comparison draft | every competitor fact dated and cited |
| 123 | Design collections | content | manual_evidence | collection design | each entry has page-specific value |
| 124 | Build useful templates | content | manual_evidence | template | usable without the app |
| 125 | Audit generated pages | qa | automated | batch verdict | near-duplicates and thin pages blocked |
| 126 | Research regional demand | research | manual_evidence | regional demand notes | region and source recorded |
| 127 | Localize content | content | manual_evidence | localized draft | reviewed by a fluent speaker |
| 128 | Verify hreflang | technical | manual_evidence | hreflang verdict | reciprocal and valid codes |
| 129 | Support local SEO when eligible | research | manual_evidence | eligibility decision | only with a real eligible location |
| 130 | Validate unique page value | qa | automated | distinct value verdict | original element and distinct wording required |
| 131 | Audit backlinks and referrals | distribution | future_connector | backlink audit | export source and date recorded |
| 132 | Find relevant prospects | distribution | model_assisted | prospect list | each prospect cites a source |
| 133 | Qualify prospects | distribution | model_assisted | qualified list | relevance reason recorded |
| 134 | Find unlinked mentions | distribution | future_connector | mention list | mention URL verified |
| 135 | Find eligible replacement links | distribution | manual_evidence | replacement list | broken link confirmed |
| 136 | Create citable assets | distribution, content | manual_evidence | asset brief | data has a documented method |
| 137 | Draft personalized pitches | distribution | model_assisted | pitch draft | marked draft_not_sent |
| 138 | Plan partnerships | distribution | model_assisted | partnership plan | no link-for-payment terms |
| 139 | Track earned coverage | distribution, analytics | manual_evidence | coverage log | live URL verified |
| 140 | Review disclosures and sponsored links | distribution, qa | automated | disclosure verdict | paid links carry rel sponsored |
| 141 | Plan page promotion | distribution | model_assisted | promotion plan | plan names channels and approvals |
| 142 | Repurpose social content | distribution | model_assisted | social drafts | claims match the approved page |
| 143 | Adapt newsletters | distribution | model_assisted | newsletter draft | drafted only |
| 144 | Identify suitable communities | distribution | manual_evidence | community list | rules page recorded |
| 145 | Draft rule-compliant answers | distribution | model_assisted | answer draft | affiliation disclosed; not posted |
| 146 | Develop creator landing pages | distribution, content | manual_evidence | landing page draft | passes candidate checks |
| 147 | Tag campaigns | distribution, analytics | model_assisted | campaign tag scheme | tags consistent and documented |
| 148 | Maintain promotion calendars | distribution | manual_evidence | calendar | owner approves dates |
| 149 | Measure referral outcomes | analytics, distribution | future_connector | referral report | only imported data |
| 150 | Redistribute updated resources | distribution | manual_evidence | redistribution drafts | substantive change recorded |
| 151 | Read Search Console metrics | analytics | automated | metrics dataset | freshness and completeness recorded |
| 152 | Segment queries and pages | analytics | automated | segments | brand split from configuration |
| 153 | Report GA4 landing pages | analytics | automated | landing page sessions | organic filter and range recorded |
| 154 | Verify conversion events | analytics, technical | automated | conversion check | markup checked after release; delivery needs GA4 evidence |
| 155 | Separate call-to-action clicks and conversions | analytics | automated | separate metrics | conversions stay unknown without attribution data |
| 156 | Reconcile sources | analytics | model_assisted | reconciliation notes | differences explained or flagged |
| 157 | Build dashboards | analytics | future_connector | dashboard | figures match the stored summary |
| 158 | Compare seasonal baselines | analytics | manual_evidence | baseline comparison | comparable periods only |
| 159 | Detect tracking gaps | analytics | automated | gap list | missing days and metrics reported |
| 160 | Rank evidence-backed actions | analytics | model_assisted | ranked actions | each action cites a measurement |
| 161 | Find CTR opportunities | analytics | automated | CTR opportunity list | computed from fresh data |
| 162 | Diagnose CTR changes | analytics | model_assisted | CTR diagnosis | confounders listed |
| 163 | Form hypotheses | analytics | model_assisted | hypotheses | each is falsifiable |
| 164 | Define metrics and guardrails | analytics | model_assisted | metric plan | primary and guardrail metrics named |
| 165 | Select comparison groups | analytics | manual_evidence | comparison groups | selection rule recorded |
| 166 | Test title changes | analytics, content | manual_evidence | test record | release approved; periods recorded |
| 167 | Evaluate CTA fit | analytics | manual_evidence | CTA evaluation | sample size stated |
| 168 | Find funnel friction | analytics | manual_evidence | friction list | steps measured, not assumed |
| 169 | Interpret confounders | analytics | model_assisted | confounder notes | dated events listed |
| 170 | Record test decisions | analytics | manual_evidence | decision record | decision, date and owner stored |
| 171 | Monitor availability | technical | automated | availability observations | alert after repeated failures |
| 172 | Detect index directive changes | technical | automated | change findings | compared with last observation |
| 173 | Detect sitemap changes | technical | automated | change findings | URL set compared with last observation |
| 174 | Detect traffic drops | analytics | automated | drop alert | suppressed on missing or partial data |
| 175 | Isolate causes | analytics, technical | model_assisted | cause analysis | evidence per candidate cause |
| 176 | Correlate deployments | analytics, technical | model_assisted | correlation notes | timestamps compared |
| 177 | Triage Search Console notifications | technical | manual_evidence | triage notes | each notice has an action |
| 178 | Set escalation severity | director, technical | automated | severity assignment | monitors assign fixed severities |
| 179 | Verify rollback recovery | technical | manual_evidence | recovery verdict | live checks after rollback |
| 180 | Write root-cause reports | technical | model_assisted | root cause report | cites observations and audit entries |
| 181 | Verify brief criteria | qa | automated | criteria verdict | path, terms and early answer checked |
| 182 | Trace evidence | qa | automated | evidence trace | each claim traced to source text |
| 183 | Check search policy | qa | automated | policy verdict | testimonial, hidden, doorway and link rules enforced |
| 184 | Verify indexability | qa | automated | indexability verdict | self-canonical and indexable |
| 185 | Test mobile, links, CTA, and accessibility | qa | automated | usability verdict | links, CTA and alt text in code; visual mobile test manual |
| 186 | Verify analytics | qa | automated | tracking verdict | tracking id present on the store CTA |
| 187 | Check diff scope | qa | automated | scope verdict | candidate path is within job targets |
| 188 | Check distinct page value | qa | automated | distinct value verdict | similarity and original element rules |
| 189 | Issue release verdict | qa | automated | QA record | bound to revision hash; deterministic failures stand |
| 190 | Verify deployed revision | qa, release_runner | automated | deployed revision verdict | live revision hash equals approved hash |
| 191 | Define roles | director | automated | role definitions | permission table enforced in code |
| 192 | Validate jobs | director | automated | validated jobs | schema and role checks on every enqueue |
| 193 | Scope permissions | release_runner, director | automated | tool and action grants | ungranted access is refused and audited |
| 194 | Isolate untrusted inputs | director, qa | automated | flagged data blocks | agents have no action tools; outputs are strict schemas |
| 195 | Schedule jobs | release_runner, director | automated | scheduled jobs | one job per window |
| 196 | Deduplicate work | release_runner, director | automated | unique jobs | repeated tick creates nothing |
| 197 | Recover failures | release_runner, director | automated | recovered jobs | expired leases requeued; releases reconciled |
| 198 | Enforce spend limits | director | automated | spend decision | no live model job without remaining budget |
| 199 | Keep audit history | director | automated | audit log | append-only with redaction |
| 200 | Run recovery drills | director | automated | drill result | failure tests pass |
