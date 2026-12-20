# Privacy and security

ChangeRadar reads Jira and Confluence to show what a requirement change affects. It writes to Jira only when a person approves a post. This page lists what it accesses, what it stores and what it never does.

## Summary

- **Runs as the person using it.** Every Jira and Confluence call uses that person's permissions (`asUser`). ChangeRadar shows only issues and pages they can already open.
- **No outside calls.** The app runs entirely on Atlassian Forge. It declares no external fetch permissions and sends no data anywhere else.
- **No personal data stored.** No names, account ids, issue text or page text is kept.
- **Writes only after approval.** Posting a comment or creating tasks needs an explicit approval, which the backend checks.
- **No AI service of its own.** Verdicts come from fixed rules over the evidence. AI explanation comes only from the ChangeRadar Rovo agent, which is read-only.

## Permissions

| Scope | Used for |
| --- | --- |
| `read:jira-work` | Read the changed issue, its links and edit history, and search related issues with JQL |
| `read:jira-user` | Show the names of page owners |
| `write:jira-work` | Post the approved comment, and create and link the follow-up tasks the person picked |
| `search:confluence` | Search Confluence pages with CQL |
| `read:page:confluence` | Read the text of the most relevant pages (at most 12 per analysis) |
| `storage:app` | Keep a record of each approved post |

Confluence is optional. Without it, the analysis covers Jira only and says so.

## What is stored

ChangeRadar stores one small record per approved post, in Forge storage inside the installation:

| Field | Example |
| --- | --- |
| Issue key | `AUTH-12` |
| Time posted | `2026-12-20T14:03:07Z` |
| Comment id | `84904` |
| Number of people mentioned | `1` |
| Keys of follow-up tasks created | `AUTH-18` |
| Number of items listed | `4` |
| Rules version | `rules-6` |

The record holds no account ids, names or text. The Jira comment is the full record of who posted and who was mentioned. It follows Jira's permissions and history.

Analysis results are never stored. Each analysis runs fresh, as the person asking. That way, one person's result can never reach someone who lacks access to the same issues and pages. Earlier development versions stored results and account ids; those records are deleted automatically the first time the panel loads.

## What is logged

Logs hold issue keys, ids, counts and timings only. For example: `analyze AUTH-12: 38 candidates, 13 shown, 1927 ms`. They never contain issue or page text, names or search terms.

## The approval step

The only code that writes to Jira is in [src/write/post.ts](../src/write/post.ts). Before it runs, the backend:

1. Refuses the request unless it carries the approval flag.
2. Refuses demo results.
3. Runs a fresh analysis as the same person, and checks every person and follow-up task in the request against it. The panel can drop people or reword messages, but it cannot add anyone or anything the analysis did not find.
4. Caps message lengths and the number of follow-up tasks (8).

The comment and tasks are created as the approving person, so Jira's own permissions decide whether they are allowed.

## Rovo agent

The agent's single action, `analyze-impact`, is read-only (`actionVerb: GET`). It returns the same analysis as the panel, run as the person chatting. The agent cannot post, notify or create anything. Asked to, it points to the panel's **Review and notify…** step.

## Reporting a problem

Please open an issue at https://github.com/him-agni/changeradar/issues. Leave out site data and personal details.
