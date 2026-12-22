# ChangeRadar

[![CI](https://github.com/him-agni/changeradar/actions/workflows/ci.yml/badge.svg)](https://github.com/him-agni/changeradar/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Before you change a requirement, see exactly what you will break and who needs to know.**

**Live demo (no install):** https://him-agni.github.io/changeradar/demo/ · **Video (2:54):** https://www.youtube.com/watch?v=DFiWFU_I_Y8 · **Home page:** https://him-agni.github.io/changeradar/ · **[Install for Jira](https://developer.atlassian.com/console/install/db367cb8-5eb8-4762-8c78-1e670a15d75a?signature=AYABeEiHIgm1QqmuOtGnUAorGpgAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBbQzG9DF%2F3Ya3AX7mdMYLAQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDNidTCPqmDly%2FKf8QQIBEIA7A8HYzGWNo91AIL%2B6yNKQDmEn39e%2FM2L0OBOLfvjBq3eAK0RErNtusGMy%2BtkGfcOEavQ8yK2M8zw%2BU%2FcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGHaswS6aFuT9yX9AL%2BbFxjAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMJAJ%2FBH9UhwCGPf6bAgEQgDue9VNCLKZz0pMVSaGyMy4LCyejgbcY8tufPNSrm%2B0lAN6yIYImWrKMLePvJ60g1ykAiuywHwoFx4ZYFgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAaCjmsJo3lc7rjMQXiwwTL4AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyN5vgskpvQtGs8SrQCARCAO6GtNKRUo5MMuNGcSc720pbh0%2Bj1ANeb7w2e8XOIZ74vzscOI%2BXH%2F2xwYtCqblvLPmbCp96Mw9vc8E8UAgAAAAAMAAAQAAAAAAAAAAAAAAAAAOQ61Uv2vX%2BJ%2BMNMwFsUxLz%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJMt983zM0RDCs1jNqIagxvFZdctLczV3CeQOavRlzDQzJ3GMmKxKBCos0ev2ctNaBH2I%2BdLUDhls8CIXxZJ2%2BfYaE%3D&product=jira&product=confluence)**

ChangeRadar is a Forge app for Jira and Confluence, built for Atlassian Codegeist 2026 (Apps for Software Teams). Open an issue whose requirement is changing and click **Analyze impact**. ChangeRadar shows the Jira work, Confluence pages and people the change touches, with the evidence behind every item. You review a drafted heads-up and approve it, and it posts as one Jira comment with real @mentions. A Rovo agent explains the result in plain language.

![ChangeRadar panel on a Jira issue: a High impact summary (3 linked in Jira, 13 found by ChangeRadar), the impact radar, and the evidence for a conflicting decision page](docs/images/panel.png)

## The problem

Requirements change mid-flight. A story's summary gets edited from "Add email login" to "Add email or SSO login", and the work that depends on the old wording keeps going: the test plan, the onboarding guide, another team's provisioning flow, a decision page that ruled SSO out.

Jira links capture only part of this. In the demo story, **Jira's own links show 3 of the 8 connected items**. The rest live in other projects, in Confluence, or only in the text. People find out late, after work has been built on the old assumption.

## What ChangeRadar does

1. **Reads the change.** It compares the issue's title and description before and after the last edit, using Jira's history, and picks out what the change *introduces* (here: SSO, IdP, SAML, OIDC).
2. **Finds connected work, as you.** Jira links, mentions of the issue key, the same epic and components, issues with similar summaries, and JQL text search in the issue's project first, then in other projects. Confluence CQL search for pages that mention the issue or the new terms. Every call runs with your permissions.
3. **Judges each item with fixed rules, and shows the evidence.** Each item is *affected*, *maybe* or *unaffected*, with a confidence, a reason and the evidence behind it: the link, the search, and a quote of at most 300 characters. Statements the change contradicts, like *"We will not integrate third-party identity providers in 2026"*, are flagged as **conflicts**.
4. **Sums it up, and copies it as a report.** A strip at the top gives the impact level (High, Medium or Low) and why, and sets how many items Jira's own links show against how many ChangeRadar found. **Copy report** puts the whole result on the clipboard as Markdown, with links to every item, ready for a Confluence page, Slack or a pull request.
5. **Shows it as a radar and a list.** The changed issue sits at the centre, affected work on the inner ring and maybe items further out. Solid spokes are Jira links; dashed spokes are connections ChangeRadar found. Click any item for its evidence, or expand the graph to full screen.
6. **Drafts the heads-up, and posts exactly what you approve.** **Review and notify…** drafts one message per owner. You can edit or drop anyone, pick follow-up tasks, and choose whether to list the flagged items. It shows the exact comment and tasks before you click **Approve and post**. Then ChangeRadar posts one comment with @mentions, and creates and links the tasks, as you.
7. **Explains it with Rovo.** **Explain with Rovo** opens the ChangeRadar agent. It calls a read-only action that returns the same analysis, then explains each verdict, cites the evidence and leads with any conflict.

| Full-screen graph | Review and notify |
| --- | --- |
| ![The impact radar in full screen](docs/images/graph-full-screen.png) | ![The review step: an editable message and one note per person to mention](docs/images/review-and-notify.png) |

## Try it

### In your browser, no install

Open the **[live demo](https://him-agni.github.io/changeradar/demo/)**. It runs the real panel, with the same analysis and approval code, in your browser. Only the Forge bridge is stood in, so nothing is sent anywhere and nothing is posted: **Approve and post** shows the exact comment it would write. Rovo needs an Atlassian site, so the demo explains that button instead.

Pick one of five changes to the same Jira and Confluence world, or edit the change yourself:

| Change | What ChangeRadar finds |
|---|---|
| **Add SSO login** (AUTH-12) | High impact: 13 items where Jira links show 3, including 2 that contradict the change (a QA plan and a security decision). |
| **Stricter account lockout** (AUTH-5) | High impact: 9 items. It flags the SSO story, whose users have no password to reset. |
| **Security alerts by push** (MOBL-7) | High impact: 10 items. The notification guidelines say security alerts must not be sent as push notifications, and the lockout story's email is replaced. |
| **Profile privacy settings** (AUTH-6) | High impact: 6 items. The data retention policy says access history cannot be deleted on request, and the audit log keeps 400 days. |
| **Bigger avatar uploads** (AUTH-8) | Medium: 4 low-confidence maybes and nothing affected. A small change gets a small answer. |

The scenarios, and two Confluence pages the notification and privacy changes need, are in [fixtures/scenarios.json](fixtures/scenarios.json). The pages do not change the AUTH-12 result, and [tests/scenarios.test.ts](tests/scenarios.test.ts) pins what the rules say for each. The rules are not tuned per scenario.

### On your own site

1. **[Install ChangeRadar](https://developer.atlassian.com/console/install/db367cb8-5eb8-4762-8c78-1e670a15d75a?signature=AYABeEiHIgm1QqmuOtGnUAorGpgAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBbQzG9DF%2F3Ya3AX7mdMYLAQAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDNidTCPqmDly%2FKf8QQIBEIA7A8HYzGWNo91AIL%2B6yNKQDmEn39e%2FM2L0OBOLfvjBq3eAK0RErNtusGMy%2BtkGfcOEavQ8yK2M8zw%2BU%2FcAB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgGHaswS6aFuT9yX9AL%2BbFxjAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMJAJ%2FBH9UhwCGPf6bAgEQgDue9VNCLKZz0pMVSaGyMy4LCyejgbcY8tufPNSrm%2B0lAN6yIYImWrKMLePvJ60g1ykAiuywHwoFx4ZYFgAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAaCjmsJo3lc7rjMQXiwwTL4AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAyN5vgskpvQtGs8SrQCARCAO6GtNKRUo5MMuNGcSc720pbh0%2Bj1ANeb7w2e8XOIZ74vzscOI%2BXH%2F2xwYtCqblvLPmbCp96Mw9vc8E8UAgAAAAAMAAAQAAAAAAAAAAAAAAAAAOQ61Uv2vX%2BJ%2BMNMwFsUxLz%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJMt983zM0RDCs1jNqIagxvFZdctLczV3CeQOavRlzDQzJ3GMmKxKBCos0ev2ctNaBH2I%2BdLUDhls8CIXxZJ2%2BfYaE%3D&product=jira&product=confluence)** on your Atlassian site. It needs Jira; Confluence is optional.
2. Open any Jira issue and find the **ChangeRadar** panel.
3. Click **Use demo data** to see the full demo story, with no setup and no data of your own.
4. To analyze a real issue, edit its summary or description, then click **Analyze impact**.

If nothing on your site connects to the issue yet, ChangeRadar says so and offers the demo story, labelled as demo data.

### The demo story

The demo data, the test suite and the seeded demo site all use one story ([fixtures/seed.json](fixtures/seed.json)). AUTH-12 changes from "Add email login" to "Add email or SSO login". The expected verdicts are written down in [fixtures/answer-key.json](fixtures/answer-key.json):

- **Affected:** the login acceptance tests (blocked by AUTH-12), the QA test plan (says email and password is the only way to sign in), another team's user provisioning (assumes every user sets a password), and a decision page that rules out SSO in 2026 (a **conflict**).
- **Maybe:** the password reset flow, the sign-in audit log and the onboarding guide.
- **Unaffected:** the session timeout story, which is linked to AUTH-12 but works the same however the user signed in.

On the live demo site, ChangeRadar checks 38 candidates and keeps 13 in about 2 seconds. Every item in the answer key gets its expected verdict.

## How it works

```mermaid
flowchart LR
  Panel["Jira issue panel<br/>(Custom UI, React, React Flow)"] -- invoke --> Resolver
  Agent["Rovo agent"] -- "analyze-impact (read-only)" --> Action
  subgraph Forge["Forge functions"]
    Resolver["Resolvers"] --> Analyze
    Action["Agent action"] --> Analyze
    Analyze["Retrieve + rules"]
    Resolver -- "only after approval" --> Post["Post comment and tasks"]
  end
  Analyze -- "asUser: issue, history, JQL" --> Jira
  Analyze -- "asUser: CQL, page text" --> Confluence
  Post -- "asUser" --> Jira
  Post -- "ids and counts" --> KVS[("Forge storage")]
```

- **Retrieval** ([src/retrieval](src/retrieval)) reads the changed issue with its links and edit history. It then runs the Jira and Confluence searches in parallel, each capped. Confluence failures never stop the analysis.
- **Rules** ([src/core/analyze.ts](src/core/analyze.ts)) score each candidate from its evidence: link type, mentions, shared terms, terms the change introduces, conflicting statements and status. They then set a verdict, a confidence, a reason and a suggested action. The rules are deterministic and tested against the answer key. The impact level and the copied report ([src/core/summary.ts](src/core/summary.ts), [src/core/report.ts](src/core/report.ts)) are built from the same result, so the panel and the report always agree.
- **The panel** ([static/panel](static/panel)) is Custom UI (React 19, Vite, TypeScript), with the radar drawn by React Flow on a collision-free ring layout. The full-screen view is a Forge modal that receives the result from the panel.
- **The approval step** ([src/core/approval.ts](src/core/approval.ts), [src/write/post.ts](src/write/post.ts)) re-runs the analysis as the approving user and accepts only people and tasks the analysis found. It builds one Atlassian Document Format comment with mentions and links.
- **The Rovo agent** ([manifest.yml](manifest.yml), [resources/agent/agent-prompt.txt](resources/agent/agent-prompt.txt), [src/core/agentView.ts](src/core/agentView.ts)) receives the change's description, each item with its evidence and location, and who owns it. Its instructions say how to judge impact, to cite edge ids and to never claim to post. Its answers were checked against the answer key over two runs ([docs/agent-eval.md](docs/agent-eval.md)).

### Why rules, not an LLM, for the verdicts

Every verdict has to be checkable. Fixed rules give the same answer every time, show exactly why, cost nothing per analysis and send no data anywhere. The AI explanation comes from Rovo, which works from the same evidence and cites it.

## Evaluation

ChangeRadar was measured on real, public Jira data as well as its own demo story, and the rules were improved from what the eval found. Full method, findings and limits: [docs/eval.md](docs/eval.md).

**Real data: held-out links.** 160 issues from Apache Jira (KAFKA, SPARK; Jira Data Center) and Red Hat Jira (WildFly; Jira Cloud), both sites in the Public Jira Dataset. Each issue's links were hidden, and ChangeRadar ran exactly as the panel does, as if opened when the change was made. Score: how many of the hidden links appear among the 25 items it shows.

| Method | Apache recall@25 | Apache hit@25 | Red Hat recall@25 | Red Hat hit@25 |
| --- | --- | --- | --- | --- |
| Jira links only (nothing linked yet) | 0% | 0% | 0% | 0% |
| Jira text search on the summary, same project | 23% | 29% | 17% | 25% |
| Newest issues in the same component | 11% | 13% | 25% | 35% |
| ChangeRadar, first version (rules-7) | 20% | 24% | 8% | 13% |
| **ChangeRadar, after the eval (rules-8)** | **35%** | **44%** | **38%** | **53%** |

**Eval-driven development.** The first run showed ChangeRadar no better than Jira's own search. Its site-wide text searches, sorted by last update, returned other teams' issues. Phrases like "cannot" in bug reports were read as conflicts, and long descriptions matched everything. The fixes: search the change's project first in Jira's own order, add a similar-summary search, require a conflict to involve what the change introduces, and rank mentions and similar titles higher. They were tuned on KAFKA and WildFly (WFLY), then checked once on projects held out from tuning: SPARK went from 17% to 33%, and WildFly Core (WFCORE) from 8% to 31%.

A Jira link is not the same as impact, and this eval leaves out Confluence and decisions. It measures the "find related issues" step.

**Demo story: the answer key, 5 runs.**

| Measure | Result |
| --- | --- |
| Verdicts matching the answer key | 9/9 in all 5 runs |
| Connected items shown (Jira links show 3 of them) | 8/8 in all 5 runs |
| Invented items; items without evidence | 0; 0 |
| Identical output across runs | yes |
| Model calls; cost per analysis | 0; $0 |

## Privacy and security

- **Your permissions only.** Every Jira and Confluence call runs as the person using the app.
- **No outside calls.** The app runs entirely on Atlassian Forge, and Forge reports it as eligible for **Runs on Atlassian**.
- **No personal data stored, and no analysis results stored.** Each analysis runs fresh for the person asking. After a post, only ids and counts are kept, one record per issue.
- **Logs** hold ids, counts, status codes and timings, never issue or page text.
- **Posts only what you reviewed.** You see the exact comment and tasks first. The backend posts only if a fresh analysis produces exactly that content, and refuses duplicates. The Rovo agent is read-only.
- **Says when it is incomplete.** If a search fails, the panel, the copied report and the Rovo agent all say so.

Details, including an end-to-end security review and what it changed: [docs/privacy-and-security.md](docs/privacy-and-security.md).

## Development

Requires Node 24 and the [Forge CLI](https://developer.atlassian.com/platform/forge/getting-started/).

```bash
npm install
npm --prefix static/panel install

npm test                 # rules, layout, report, approval and agent payload tests against the demo story
npm run typecheck        # backend and panel
npm run build:panel      # build the panel before deploying
npm run eval             # dataset eval on public Apache and Red Hat Jira (cached after the first run)

forge deploy
forge install            # Jira; add Confluence with: forge install --product confluence
```

- **Preview the panel locally** without deploying: `npm --prefix static/panel run preview`. It uses a stand-in Forge bridge over the demo story. URL options such as `?auto=demo&select=AUTH-14` are listed in [static/panel/preview/main.ts](static/panel/preview/main.ts) and [static/panel/preview/bridge.ts](static/panel/preview/bridge.ts).
- **Seed a demo site** with the story: `SEED_SITE=your-site.atlassian.net node scripts/seed.ts`. It uses `SEED_EMAIL` and `SEED_API_TOKEN`.
- **Check the analysis on a live site:** `SEED_SITE=your-site.atlassian.net npx vitest run --config vitest.live.config.mts`.

On Windows, run `npm test` from a path with an uppercase drive letter (`C:\...`).

## Roadmap

- More from the [eval](docs/eval.md): links with little shared text ("incorporates"), and ranking the 1 in 5 retrieved links on Apache that still fall below the top 25.
- Warn automatically when a requirement is edited, before anyone asks.
- Admin settings: which projects and spaces to search, and how sensitive the rules are.
- Teamwork Graph as an extra source of connections.
- Impact on code: pull requests and repositories in Bitbucket.
- Feedback on verdicts ("this one is wrong"), to tune the rules per site.
- What changed since the last heads-up: new items and changed verdicts, kept as ids only.
- A Marketplace listing.

## License

[MIT](LICENSE)
