# Evaluation

Two questions:

1. **On real Jira data, does ChangeRadar put the issues that turned out to be related in front of you?** Measured on 160 issues from two public Jira sites, with their links held out.
2. **On the planted demo story, are its verdicts right, stable and free of invented items?** Measured by running the answer key 5 times.

Short version: the demo story is solved exactly, every time. On real data, ChangeRadar finds about 1 in 5 held-out links (Apache) and 1 in 12 (Red Hat), which is no better than Jira's own text search. The cause is clear and fixable: ChangeRadar's searches retrieve twice as many of the links as it shows, but on large multi-project sites the results it shows are mostly from other projects. Details, causes and fixes are below.

## 1. Held-out links on real Jira data

### Data

| Site | Product | Projects | Issues | Held-out links |
| --- | --- | --- | --- | --- |
| [Apache Jira](https://issues.apache.org/jira) | Jira Data Center | KAFKA, SPARK | 80 | 115 |
| [Red Hat Jira](https://redhat.atlassian.net) | Jira Cloud | WFLY, WFCORE (WildFly) | 80 | 148 |

Both sites are part of the Public Jira Dataset (Montgomery et al., MSR 2022). The eval reads them live through their public REST APIs instead of the dataset's database dump, because ChangeRadar's retrieval is JQL search and a dump has no JQL engine. On Red Hat's Jira Cloud, ChangeRadar's own Cloud requests run unchanged.

**Sample.** From each project, issues created between 1 January and 30 June 2024 with 1 to 10 links and a description of at least 80 characters (pools of 237, 164, 231 and 100 issues). 40 issues per project are picked at even spacing by key, so the sample is fixed and contains no hand-picked issues.

### Method

For each issue, its links are removed from what ChangeRadar sees, and ChangeRadar runs exactly as the panel does: read the issue and its edit history, run the Jira searches, then apply the rules. The linked issues that still exist are the answer. The question is: if nobody had linked these issues yet, would ChangeRadar have shown them?

- **Recall@25**: share of an issue's links among the 25 items the panel shows, averaged over issues, with a 95% bootstrap interval. **Hit@25**: share of issues with at least one link shown. **MRR**: 1 / rank of the first link shown.
- Precision is not reported. An unlinked item can still be affected, so a shown item without a link is not necessarily wrong.
- **At the time.** The issues are from 2024 and the eval ran in December 2026. ChangeRadar is meant to be opened when a change is made, so the main rows limit every search to issues created up to 30 days after the change. Rows marked "today" search the site as it is now.
- Confluence is not part of this eval (it reports as unavailable). Neither is the Rovo agent, which cannot be run programmatically; the agent was checked by hand in [agent-eval.md](agent-eval.md).

Baselines:

- **Jira links only**: what Jira shows when nothing is linked yet. 0 by construction.
- **Jira text search**: the summary's words in Jira's own text search, same project, top 25 in Jira's default order. That order is relevance on Data Center and newest first on Cloud.
- **Same component**: the newest 25 issues in the same component (or project) when the issue was written.

### Results

| Method | Apache recall@25 (95% CI) | Apache hit@25 | Red Hat recall@25 (95% CI) | Red Hat hit@25 |
| --- | --- | --- | --- | --- |
| Jira links only (links held out) | 0% | 0% | 0% | 0% |
| Jira text search on the summary, same project | 23% (15–32) | 29% | 17% (10–24) | 25% |
| Newest issues in the same component | 11% (5–18) | 13% | 25% (17–33) | 35% |
| **ChangeRadar** | **20% (12–29)** | **24%** | **8% (3–13)** | **13%** |
| ChangeRadar, run today | 15% (8–23) | 19% | 7% (3–12) | 10% |
| ChangeRadar today, everything its searches returned (no cut-off) | 30% (21–40) | 36% | 11% (5–17) | 15% |

Full tables, including MRR, per-link-type recall and the what-if variants: [eval/results/tables.md](../eval/results/tables.md).

### Findings

1. **ChangeRadar is not yet better than the simple baselines at finding linked issues.** On Apache, it is level with Jira's text search: 20% against 23%, with overlapping intervals. On Red Hat it is behind both baselines: WildFly's components predict links well (25%), and ChangeRadar's ranking does not weigh them enough.
2. **Ranking and the 25-item cut-off lose half of what retrieval finds.** On Apache, ChangeRadar's searches return 30% of the links, but only 15% make it into the 25 items shown. 18 of the 99 missed links were retrieved and then ranked out.
3. **Most shown items come from other projects.** ChangeRadar's two text searches run across the whole site, newest first, 20 results each. On Apache (hundreds of projects), 59% of shown items are from another project; on Red Hat it is 86%. Every one of the 160 issues hit the 20-result limit on a text search. ChangeRadar was designed for a team's own site, where cross-project items are meaningful. On a large shared site, they are noise.
4. **Jira Cloud cannot rank search results by relevance.** On redhat.atlassian.net, a text search returns the newest matches first, with or without `ORDER BY relevance`. That is why the text-search baseline scores 0% there when run today. ChangeRadar runs on Cloud, so it must narrow its queries and rank a larger pool itself; it cannot rely on Jira to rank.
5. **Mentions are the strongest signal.** Of the 16 linked issues ChangeRadar showed on Apache when run today, 14 had an issue-key mention and 15 a text match. Where people write the key, ChangeRadar finds the link.
6. **Verdicts are cautious.** Of the linked issues it found, ChangeRadar called most "maybe affected" (19 of 22 on Apache, 11 of 12 on Red Hat). This is acceptable because a Jira link is not the same as impact (see Limits).
7. **Some link types are out of reach for text.** Red Hat's most common link type is Cloners (67 of 148): backport clones, often in another project and created later. Incorporates links (24) carry little shared text. Neither text search nor ChangeRadar finds many of them.

### Limits of this eval

- **A link is a proxy for impact, not the same thing.** Links include clones, backports and duplicates, which a requirement change does not necessarily affect. ChangeRadar answers a narrower question ("what will this change break?"), so this eval scores only its "find related issues" step.
- **Several ChangeRadar signals are not exercised.** Confluence pages and decisions are unavailable here. Few of these issues have a description edit, so the "introduced terms" that drive conflict detection are mostly missing.
- **"At the time" is approximate.** Issue text and status are as they are today, not as they were in 2024.
- **Small sample.** 80 issues per site; the intervals are wide.
- **Not comparable to link-type classifiers.** Published BERT baselines for link-type prediction on the Public Jira Dataset (for example macro F1 0.64 over 9 link types) classify the type of a known pair of issues. This eval asks which issues to show out of the whole site.

### What we will change

| Change | Why (from the numbers) |
| --- | --- |
| Rank a larger pool and weigh same-project and same-component items higher. Keep items from other projects only when there is explicit evidence (a link, mention or conflict). | Retrieval finds 2× what is shown; 59–86% of shown items are from other projects; the same component alone scores 25% on Red Hat. |
| Add a "similar summary" search that requires several title terms together, in the change's project. | Jira's summary search is the strongest single baseline on Apache. On Cloud, narrower queries are the only way to get relevant results. |
| Prefer issues created near the change, not the newest on the site. | Running at the time beats running today (20% against 15% on Apache). |
| Re-run this eval on SPARK and WFCORE after tuning on KAFKA and WFLY. | Keeps the gain honest (no tuning on the test projects). |

### Datasets considered

| Dataset | Used | Why |
| --- | --- | --- |
| Public Jira Dataset (Apache, Red Hat) | Yes, live | Same issues and links as the dump, and a JQL engine ChangeRadar can query |
| Apache Jira historical issues | Yes | Read live from issues.apache.org |
| Red Hat Jira | Yes | Jira Cloud, so the app's own Cloud requests run unchanged |
| TAWOS | Not this round | A database dump: no JQL engine to run ChangeRadar's searches against |
| SEOSS 33, CoEST | No | Traceability between requirements, issues and code, not issue-to-issue impact on a Jira site |
| EBT, GitBugs/BugHub | No | Not Jira sites ChangeRadar can query; a possible later source for duplicate detection |

## 2. The answer key, 5 runs

The demo story ([fixtures/answer-key.json](../fixtures/answer-key.json)): AUTH-12 changes from "Add email login" to "Add email or SSO login".

| Measure | Result |
| --- | --- |
| Verdicts matching the answer key | 9/9 in all 5 runs |
| Connected items shown | 8/8 in all 5 runs |
| Invented items (not returned by retrieval) | 0 in all 5 runs |
| Items without evidence; snippets over 300 characters | 0; 0 |
| Conflicts found | 2 (the decision page, and the QA plan's "only way to sign in") |
| Identical output across runs | yes |
| Model calls; cost | 0; $0 |
| Analysis time per run | about 1 to 25 ms |

The same 9 verdicts held on the live demo site (tests/live.check.ts). The answer key was written with the demo story, and the rules were tuned while building it. It shows that the analysis is exact, stable and grounded, not that it generalises; section 1 measures that.

## Reproduce

```bash
npm run eval          # both evals; the first run fetches about 4,000 responses politely, then caches them
node eval/report.mjs  # rebuilds eval/results/tables.md from the result files
```

The eval reads anonymously, sends a generic User-Agent, keeps at most 2 requests in flight with 300 ms between starts, and caches every response in `eval/.cache` (not committed). The result files contain issue keys, counts and link types only, never issue text. The live sites change over time, so a later rerun can differ slightly.
