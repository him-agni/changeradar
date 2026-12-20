## Held-out links: summary

- **Apache**: Apache Jira (issues.apache.org/jira, Jira Data Center). 80 issues (40 KAFKA, 40 SPARK), created 2024-01-01 to 2024-07-01, 115 held-out links. Run 2026-12-20, rules-7.
- **Red Hat**: Red Hat Jira (redhat.atlassian.net, Jira Cloud). 80 issues (40 WFLY, 40 WFCORE), created 2024-01-01 to 2024-07-01, 148 held-out links. Run 2026-12-20, rules-7.

| Method | Apache recall@25 (95% CI) | Apache hit@25 | Apache MRR | Red Hat recall@25 (95% CI) | Red Hat hit@25 | Red Hat MRR |
| --- | --- | --- | --- | --- | --- | --- |
| Jira links only (links held out) | 0% (0–0) | 0% | 0.000 | 0% (0–0) | 0% | 0.000 |
| Jira text search on the summary, same project (at the time) | 23% (15–32) | 29% | 0.175 | 17% (10–24) | 25% | 0.026 |
| Newest issues in the same component (at the time) | 11% (5–18) | 13% | 0.014 | 25% (17–33) | 35% | 0.125 |
| **ChangeRadar, at the time** | 20% (12–29) | 24% | 0.049 | 8% (3–13) | 13% | 0.020 |
| Jira text search on the summary, same project (today) | 34% (24–44) | 39% | 0.245 | 0% (0–0) | 0% | 0.000 |
| ChangeRadar, as shipped, run today | 15% (8–23) | 19% | 0.041 | 7% (3–12) | 10% | 0.019 |
| ChangeRadar today, ranked by pre-score only | 15% (8–23) | 19% | 0.049 | 7% (3–12) | 10% | 0.032 |
| ChangeRadar today, retrieval before ranking (no cut-off) | 30% (21–40) | 36% | n/a | 11% (5–17) | 15% | n/a |
| What if (today): text searches in relevance order | 32% (23–42) | 39% | 0.069 | 11% (5–17) | 15% | 0.041 |
| What if (today): relevance order, change’s project only | 32% (22–42) | 38% | 0.065 | 11% (5–17) | 15% | 0.041 |

Recall@25 is per issue (each issue counts once). Per link:

| Method | Apache links found | Red Hat links found |
| --- | --- | --- |
| Jira text search on the summary, same project (at the time) | 28 of 115 (24%) | 22 of 148 (15%) |
| Newest issues in the same component (at the time) | 10 of 115 (9%) | 37 of 148 (25%) |
| **ChangeRadar, at the time** | 22 of 115 (19%) | 12 of 148 (8%) |
| Jira text search on the summary, same project (today) | 40 of 115 (35%) | 0 of 148 (0%) |
| ChangeRadar, as shipped, run today | 16 of 115 (14%) | 9 of 148 (6%) |
| ChangeRadar today, retrieval before ranking (no cut-off) | 34 of 115 (30%) | 16 of 148 (11%) |
| What if (today): text searches in relevance order | 34 of 115 (30%) | 16 of 148 (11%) |
| What if (today): relevance order, change’s project only | 34 of 115 (30%) | 14 of 148 (9%) |

## Apache: detail

By link type (share of links found):

| Link type | Links | Text search (at the time) | ChangeRadar (at the time) | ChangeRadar (today) | ChangeRadar retrieval (today) |
| --- | --- | --- | --- | --- | --- |
| Reference | 46 | 33% | 20% | 20% | 30% |
| Duplicate | 28 | 25% | 14% | 14% | 36% |
| Cloners | 12 | 17% | 42% | 0% | 8% |
| Blocker | 9 | 0% | 22% | 11% | 56% |
| Child-Issue | 7 | 29% | 0% | 0% | 14% |
| Problem/Incident | 5 | 20% | 20% | 20% | 20% |
| Completes | 3 | 0% | 0% | 0% | 0% |
| Container | 2 | 50% | 50% | 50% | 50% |
| Supercedes | 2 | 0% | 0% | 0% | 0% |
| Issue split | 1 | 0% | 0% | 0% | 100% |

By kind of link:

| Links that… | Links | Share | Text search (at the time) | ChangeRadar (today) | ChangeRadar (at the time) |
| --- | --- | --- | --- | --- | --- |
| point to an issue created before the change | 61 | 53% | 31% | 11% | 20% |
| point to an issue created after it | 54 | 47% | 17% | 17% | 19% |
| stay in the project | 112 | 97% | 25% | 14% | 19% |
| cross projects | 3 | 3% | 0% | 0% | 33% |

What ChangeRadar did:

| Measure | Value |
| --- | --- |
| Linked issues shown (today) | 16 of 115 |
| Evidence on those (an item can have several kinds) | text-match 15, mentions 14, same-component 3, conflict 2 |
| Verdicts on those (today) | maybe 13, affected 3 |
| Verdicts on linked issues found at the time | maybe 19, affected 3 |
| Missed links that retrieval did return (ranked below 25 or filtered) | 18 of 99 |
| Shown items from another project (today) | 1153 of 1966 (59%) |
| Shown items from another project (at the time) | 808 of 1828 (44%) |
| Issues where a text search hit its limit | 80 of 80 |
| Average items shown / retrieved | 24.6 / 61.0 |
| Requests to the site (first run; reruns use the cache) | 2121 |

## Red Hat: detail

By link type (share of links found):

| Link type | Links | Text search (at the time) | ChangeRadar (at the time) | ChangeRadar (today) | ChangeRadar retrieval (today) |
| --- | --- | --- | --- | --- | --- |
| Cloners | 67 | 12% | 6% | 3% | 6% |
| Related | 25 | 12% | 24% | 12% | 32% |
| Incorporates | 24 | 4% | 0% | 0% | 0% |
| Blocks | 10 | 20% | 0% | 0% | 0% |
| Duplicate | 7 | 43% | 0% | 14% | 14% |
| Triggers | 7 | 57% | 29% | 29% | 29% |
| Depend | 4 | 25% | 0% | 0% | 0% |
| Causality | 2 | 0% | 0% | 0% | 0% |
| Document | 1 | 0% | 0% | 100% | 100% |
| Work item split | 1 | 0% | 0% | 0% | 0% |

By kind of link:

| Links that… | Links | Share | Text search (at the time) | ChangeRadar (today) | ChangeRadar (at the time) |
| --- | --- | --- | --- | --- | --- |
| point to an issue created before the change | 80 | 54% | 9% | 4% | 4% |
| point to an issue created after it | 68 | 46% | 22% | 9% | 13% |
| stay in the project | 88 | 59% | 25% | 6% | 6% |
| cross projects | 60 | 41% | 0% | 7% | 12% |

What ChangeRadar did:

| Measure | Value |
| --- | --- |
| Linked issues shown (today) | 9 of 148 |
| Evidence on those (an item can have several kinds) | mentions 9, text-match 8, same-component 2, conflict 1 |
| Verdicts on those (today) | maybe 7, affected 2 |
| Verdicts on linked issues found at the time | maybe 11, affected 1 |
| Missed links that retrieval did return (ranked below 25 or filtered) | 7 of 139 |
| Shown items from another project (today) | 1627 of 1893 (86%) |
| Shown items from another project (at the time) | 1354 of 1649 (82%) |
| Issues where a text search hit its limit | 80 of 80 |
| Average items shown / retrieved | 23.7 / 48.7 |
| Requests to the site (first run; reruns use the cache) | 1917 |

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
| Analysis time per run | 1.09–7.21 ms |
