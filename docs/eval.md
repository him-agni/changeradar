# Evaluation

Two questions:

1. **On real Jira data, does ChangeRadar put the issues that turned out to be related in front of you?** Measured on 160 issues from two public Jira sites, with their links held out.
2. **On the planted demo story, are its verdicts right, stable and free of invented items?** Measured by running the answer key 5 times.

The first eval found real weaknesses, so the rules and searches were changed and measured again. Below: the method, the first result (rules-7), what we changed and why (rules-8), and the result after the change.

**Short version.** On real data, rules-7 found 20% (Apache) and 8% (Red Hat) of the held-out links among the 25 items it shows, which was no better than Jira's own text search. The eval pointed to three causes. After fixing them, rules-8 finds **35%** and **38%**, ahead of both baselines on both sites. The gain held on projects that were not used for tuning. The demo story still scores 9 of 9, identically in all 5 runs.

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
- **Tuning and test split.** The rules-8 changes were made while looking only at KAFKA and WFLY. SPARK and WFCORE were held out and run once, after the changes were final.
- Confluence is not part of this eval (it reports as unavailable). Neither is the Rovo agent, which cannot be run programmatically; the agent was checked by hand in [agent-eval.md](agent-eval.md).

Baselines:

- **Jira links only**: what Jira shows when nothing is linked yet. 0 by construction.
- **Jira text search**: the summary's words in Jira's own text search, same project, top 25 in Jira's default order. That order is relevance on Data Center and newest first on Cloud.
- **Same component**: the newest 25 issues in the same component (or project) when the issue was written.

### Results

At the time of the change:

| Method | Apache recall@25 (95% CI) | Apache hit@25 | Apache MRR | Red Hat recall@25 (95% CI) | Red Hat hit@25 | Red Hat MRR |
| --- | --- | --- | --- | --- | --- | --- |
| Jira links only (links held out) | 0% | 0% | 0 | 0% | 0% | 0 |
| Jira text search on the summary, same project | 23% (15–32) | 29% | 0.18 | 17% (10–24) | 25% | 0.03 |
| Newest issues in the same component | 11% (5–18) | 13% | 0.01 | 25% (17–33) | 35% | 0.13 |
| ChangeRadar rules-7 (before) | 20% (12–29) | 24% | 0.05 | 8% (3–13) | 13% | 0.02 |
| **ChangeRadar rules-8 (after)** | **35% (25–45)** | **44%** | **0.24** | **38% (29–46)** | **53%** | **0.30** |

Per project. KAFKA and WFLY were used for tuning; SPARK and WFCORE were held out:

| Project | Used for | rules-7 | rules-8 | Jira text search | Same component |
| --- | --- | --- | --- | --- | --- |
| Apache KAFKA | tuning | 23% | **36%** | 19% | 14% |
| Apache SPARK | held out | 17% | **33%** | 27% | 9% |
| Red Hat WFLY | tuning | 8% | **44%** | 6% | 20% |
| Red Hat WFCORE | held out | 8% | **31%** | 28% | 30% |

Run today (no time limit), ChangeRadar went from 15% to 43% on Apache and from 7% to 21% on Red Hat. Red Hat is lower today because Jira Cloud returns the newest matches first, and two years of newer issues now crowd the results.

Full tables, including per-link-type recall, are in [eval/results/tables.md](../eval/results/tables.md). The rules-7 tables are in [eval/results/rules-7/tables.md](../eval/results/rules-7/tables.md).

### What the first eval found (rules-7)

1. **Not better than the baselines.** 20% against 23% for Jira's text search on Apache; 8% against 17% and 25% on Red Hat.
2. **The text searches found almost nothing.** ChangeRadar searched the whole site for the change's terms, sorted by last update. On the tuning projects these two searches, 20 results each, returned none of the linked issues. Sorting by last update brings up whatever was edited most recently across hundreds of projects: 59% (Apache) and 86% (Red Hat) of shown items came from other projects.
3. **Bug reports looked like conflicts.** A "conflict" was any sentence with "cannot", "will not" or "only" that shared a term with the change. Bug reports are full of these, so on real data 151 of the 167 "affected" items in KAFKA's top 5 lists were conflict false positives. Because the list sorts by verdict, they pushed everything else down.
4. **Long descriptions matched everything.** Real changes have 20 to 70 distinctive terms (stack traces, class names), so almost every candidate shared some.
5. **Mentions were the best signal but were ranked low.** Of the linked issues ChangeRadar did retrieve, most were found because someone wrote the issue key. A done issue that mentioned the key scored below text-only noise and was cut.
6. **Jira Cloud cannot rank by relevance.** On redhat.atlassian.net, a text search returns the newest matches first, with or without `ORDER BY relevance`. On Cloud, ChangeRadar has to narrow its queries and rank results itself.

### What we changed (rules-8)

| Change | Evidence from the eval |
| --- | --- |
| Text searches run in the change's own project first (15 results), then in other projects (10 results), in Jira's own order instead of by last update. | A probe on the tuning projects: the same query found 0 of 60 KAFKA links sorted by last update, and 7 without that sort. |
| A new "similar summary" search: both of the first two title terms in the summary, in the change's project. | Best single query on WFLY (17 of 75 links). |
| Component search includes done issues, newest first. Done work is still at most "maybe" and ranks lower. | Same-component was the strongest baseline on Red Hat. |
| A conflict needs something the change introduces: a "will not" sentence must name a new term, and "only" sentences count only when the change adds an alternative. | Removed the conflict false positives; the demo's 2 conflicts are unchanged. |
| Only a change's first 12 distinctive terms (title first) count, plus every term it introduces. | Stops long bug reports from matching every issue. The demo change has 7 terms, so it is unaffected. |
| Within a verdict, items that mention the issue key, share title terms, or sit in the change's project rank higher. Verdicts are unchanged. | Raised MRR on the tuning projects from 0.20 to 0.27 (KAFKA) and from 0.16 to 0.25 (WFLY). |

Each change was measured on the tuning projects before the next one; [eval/tune.eval.ts](../eval/tune.eval.ts) is the loop. The answer key and the integration tests passed after every step, and the live check on the demo site (9 of 9) after the last.

### Findings now (rules-8)

- **Ahead of both baselines on both sites, at the time of the change.** On Apache, ChangeRadar finds 35% against 23% for Jira's text search. On Red Hat, 38% against 25% for the same component. The intervals still overlap a little, so with 80 issues per site this is a clear but not a large-sample result.
- **About half of the changes get at least one related issue in front of the user** (44% on Apache, 53% on Red Hat), and the first one is near the top (MRR 0.24 and 0.30).
- **Fewer items from other projects:** run today, 15% on Apache and 29% on Red Hat, down from 59% and 86%.
- **Still missed:** links whose issues share little text (Red Hat "Incorporates" links, 8%), and long-range links. On Apache (run today), 12 of the 66 missed links were retrieved but ranked below 25.
- **Verdicts stay cautious.** Most linked issues found are "maybe affected". A Jira link is not the same as impact, so that is the intended reading.

### Limits of this eval

- **A link is a proxy for impact, not the same thing.** Links include clones, backports and duplicates, which a requirement change does not necessarily affect. This eval scores only the "find related issues" step.
- **Several ChangeRadar signals are not exercised.** Confluence pages and decisions are unavailable here. Few of these issues have a description edit, so the "introduced terms" that drive conflict detection are mostly missing.
- **"At the time" is approximate.** Issue text and status are as they are today, not as they were in 2024.
- **Small sample.** 80 issues per site, 2 projects each; the intervals are wide. The rules were tuned on half of the projects, and the other half is the fairer number.
- **Not comparable to link-type classifiers.** Published BERT baselines for link-type prediction on the Public Jira Dataset (for example macro F1 0.64 over 9 link types) classify the type of a known pair of issues. This eval asks which issues to show out of the whole site.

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

| Measure | Result (rules-8) |
| --- | --- |
| Verdicts matching the answer key | 9/9 in all 5 runs |
| Connected items shown | 8/8 in all 5 runs |
| Invented items (not returned by retrieval) | 0 in all 5 runs |
| Items without evidence; snippets over 300 characters | 0; 0 |
| Conflicts found | 2 (the decision page, and the QA plan's "only way to sign in") |
| Identical output across runs | yes |
| Model calls; cost | 0; $0 |
| Analysis time per run | about 1 to 6 ms |

The same 9 verdicts hold on the live demo site (tests/live.check.ts), before and after the rules-8 change. The answer key was written with the demo story, and the rules were first tuned while building it. It shows that the analysis is exact, stable and grounded; section 1 measures how it generalises.

## Reproduce

```bash
npm run eval                                   # both evals; the first run fetches about 3,500 responses politely, then caches them
node eval/report.mjs                           # rebuilds eval/results/tables.md from the result files
EVAL_SPLIT=tune npx vitest run --config vitest.eval.config.mts eval/tune.eval.ts   # the tuning loop (EVAL_SPLIT=test for the held-out projects)
```

The eval reads anonymously, sends a generic User-Agent, keeps at most 2 requests in flight with 300 ms between starts, and caches every response in `eval/.cache` (not committed). The result files contain issue keys, counts and link types only, never issue text. The live sites change over time, so a later rerun can differ slightly.
