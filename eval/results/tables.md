## Held-out links: summary

- **Apache**: Apache Jira (issues.apache.org/jira, Jira Data Center). 80 issues (40 KAFKA, 40 SPARK), created 2024-01-01 to 2024-07-01, 115 held-out links. Run 2026-12-20, rules-8.
- **Red Hat**: Red Hat Jira (redhat.atlassian.net, Jira Cloud). 80 issues (40 WFLY, 40 WFCORE), created 2024-01-01 to 2024-07-01, 148 held-out links. Run 2026-12-20, rules-8.

| Method | Apache recall@25 (95% CI) | Apache hit@25 | Apache MRR | Red Hat recall@25 (95% CI) | Red Hat hit@25 | Red Hat MRR |
| --- | --- | --- | --- | --- | --- | --- |
| Jira links only (links held out) | 0% (0–0) | 0% | 0.000 | 0% (0–0) | 0% | 0.000 |
| Jira text search on the summary, same project (at the time) | 23% (15–32) | 29% | 0.175 | 17% (10–24) | 25% | 0.026 |
| Newest issues in the same component (at the time) | 11% (5–18) | 13% | 0.014 | 25% (17–33) | 35% | 0.125 |
| **ChangeRadar, at the time** | 35% (25–45) | 44% | 0.236 | 38% (29–46) | 53% | 0.298 |
| Jira text search on the summary, same project (today) | 34% (24–44) | 39% | 0.245 | 0% (0–0) | 0% | 0.000 |
| ChangeRadar, as shipped, run today | 43% (33–54) | 50% | 0.193 | 21% (14–29) | 31% | 0.133 |
| ChangeRadar today, ranked by pre-score only | 43% (33–54) | 50% | 0.134 | 21% (14–29) | 31% | 0.101 |
| ChangeRadar today, retrieval before ranking (no cut-off) | 53% (43–64) | 59% | n/a | 21% (14–29) | 31% | n/a |

Recall@25 is per issue (each issue counts once). Per link:

| Method | Apache links found | Red Hat links found |
| --- | --- | --- |
| Jira text search on the summary, same project (at the time) | 28 of 115 (24%) | 22 of 148 (15%) |
| Newest issues in the same component (at the time) | 10 of 115 (9%) | 37 of 148 (25%) |
| **ChangeRadar, at the time** | 42 of 115 (37%) | 52 of 148 (35%) |
| Jira text search on the summary, same project (today) | 40 of 115 (35%) | 0 of 148 (0%) |
| ChangeRadar, as shipped, run today | 49 of 115 (43%) | 33 of 148 (22%) |
| ChangeRadar today, retrieval before ranking (no cut-off) | 61 of 115 (53%) | 33 of 148 (22%) |

## Before and after (recall@25 at the time, per project)

| Project | Used for | ChangeRadar rules-7 | ChangeRadar rules-8 | Jira text search | Same component |
| --- | --- | --- | --- | --- | --- |
| Apache KAFKA | tuning | 23% | **36%** | 19% | 14% |
| Apache SPARK | held out | 17% | **33%** | 27% | 9% |
| Red Hat WFLY | tuning | 8% | **44%** | 6% | 20% |
| Red Hat WFCORE | held out | 8% | **31%** | 28% | 30% |

## Apache: detail

By link type (share of links found):

| Link type | Links | Text search (at the time) | ChangeRadar (at the time) | ChangeRadar (today) | ChangeRadar retrieval (today) |
| --- | --- | --- | --- | --- | --- |
| Reference | 46 | 33% | 43% | 46% | 59% |
| Duplicate | 28 | 25% | 25% | 50% | 57% |
| Cloners | 12 | 17% | 67% | 42% | 42% |
| Blocker | 9 | 0% | 22% | 44% | 67% |
| Child-Issue | 7 | 29% | 29% | 29% | 43% |
| Problem/Incident | 5 | 20% | 20% | 20% | 20% |
| Completes | 3 | 0% | 0% | 0% | 33% |
| Container | 2 | 50% | 50% | 50% | 50% |
| Supercedes | 2 | 0% | 0% | 0% | 0% |
| Issue split | 1 | 0% | 100% | 100% | 100% |

By kind of link:

| Links that… | Links | Share | Text search (at the time) | ChangeRadar (today) | ChangeRadar (at the time) |
| --- | --- | --- | --- | --- | --- |
| point to an issue created before the change | 61 | 53% | 31% | 31% | 43% |
| point to an issue created after it | 54 | 47% | 17% | 56% | 30% |
| stay in the project | 112 | 97% | 25% | 43% | 36% |
| cross projects | 3 | 3% | 0% | 33% | 67% |

What ChangeRadar did:

| Measure | Value |
| --- | --- |
| Linked issues shown (today) | 49 of 115 |
| Evidence on those (an item can have several kinds) | text-match 44, mentions 28, same-component 3, conflict 2, same-epic 1 |
| Verdicts on those (today) | maybe 47, affected 2 |
| Verdicts on linked issues found at the time | maybe 40, affected 2 |
| Missed links that retrieval did return (ranked below 25 or filtered) | 12 of 66 |
| Shown items from another project (today) | 297 of 1950 (15%) |
| Shown items from another project (at the time) | 350 of 1904 (18%) |
| Issues where a text search hit its limit | 80 of 80 |
| Average items shown / retrieved | 24.4 / 76.8 |
| Requests to the site (first run; reruns use the cache) | 1721 |

## Red Hat: detail

By link type (share of links found):

| Link type | Links | Text search (at the time) | ChangeRadar (at the time) | ChangeRadar (today) | ChangeRadar retrieval (today) |
| --- | --- | --- | --- | --- | --- |
| Cloners | 67 | 12% | 52% | 25% | 25% |
| Related | 25 | 12% | 32% | 36% | 36% |
| Incorporates | 24 | 4% | 8% | 0% | 0% |
| Blocks | 10 | 20% | 10% | 0% | 0% |
| Duplicate | 7 | 43% | 43% | 43% | 43% |
| Triggers | 7 | 57% | 43% | 43% | 43% |
| Depend | 4 | 25% | 0% | 0% | 0% |
| Causality | 2 | 0% | 0% | 0% | 0% |
| Document | 1 | 0% | 0% | 100% | 100% |
| Work item split | 1 | 0% | 0% | 0% | 0% |

By kind of link:

| Links that… | Links | Share | Text search (at the time) | ChangeRadar (today) | ChangeRadar (at the time) |
| --- | --- | --- | --- | --- | --- |
| point to an issue created before the change | 80 | 54% | 9% | 15% | 35% |
| point to an issue created after it | 68 | 46% | 22% | 31% | 35% |
| stay in the project | 88 | 59% | 25% | 27% | 47% |
| cross projects | 60 | 41% | 0% | 15% | 18% |

What ChangeRadar did:

| Measure | Value |
| --- | --- |
| Linked issues shown (today) | 33 of 148 |
| Evidence on those (an item can have several kinds) | text-match 31, mentions 16, same-component 4 |
| Verdicts on those (today) | maybe 30, affected 3 |
| Verdicts on linked issues found at the time | maybe 51, affected 1 |
| Missed links that retrieval did return (ranked below 25 or filtered) | 0 of 115 |
| Shown items from another project (today) | 513 of 1758 (29%) |
| Shown items from another project (at the time) | 386 of 1617 (24%) |
| Issues where a text search hit its limit | 80 of 80 |
| Average items shown / retrieved | 22.0 / 61.3 |
| Requests to the site (first run; reruns use the cache) | 1603 |

## Answer key, 5 runs

| Measure | Result |
| --- | --- |
| Verdicts matching the answer key | 9/9, 9/9, 9/9, 9/9, 9/9 |
| Connected items shown | 8/8, 8/8, 8/8, 8/8, 8/8 |
| Invented items (not returned by retrieval) | 0, 0, 0, 0, 0 |
| Items without evidence; snippets over 300 characters | 0; 0 |
| Conflicts found | 2 |
| Identical output across runs | yes |
| Model calls; cost | 0; $0 |
| Analysis time per run | 1.22–5.76 ms |
