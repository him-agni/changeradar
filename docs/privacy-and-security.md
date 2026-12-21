# Privacy and security

ChangeRadar reads Jira and Confluence to show what a requirement change affects. It writes to Jira only when a person approves a post. This page lists what it accesses, what it stores and what it never does.

## Summary

- **Runs as the person using it.** Every Jira and Confluence call uses that person's permissions (`asUser`). ChangeRadar shows only issues and pages they can already open.
- **No outside calls.** The app runs entirely on Atlassian Forge. It declares no external fetch permissions and sends no data anywhere else.
- **No personal data stored.** No names, account ids, issue text or page text is kept. The stored record holds issue keys, a comment id and counts (see below).
- **Writes only what was reviewed.** The person sees the exact comment and tasks before approving, and the backend posts only if a fresh analysis produces exactly that content.
- **No AI service of its own.** Verdicts come from fixed rules over the evidence. AI explanation comes only from the ChangeRadar Rovo agent, which is read-only.

## Permissions

| Scope | Used for |
| --- | --- |
| `read:jira-work` | Read the changed issue, its links and edit history, and search related issues with JQL |
| `read:jira-user` | Show the names of page owners |
| `write:jira-work` | Post the approved comment, and create and link the follow-up tasks the person picked |
| `search:confluence` | Search Confluence pages with CQL |
| `read:page:confluence` | Read the text of the most relevant pages (at most 12 per analysis) |
| `storage:app` | Keep a record of the last approved post on each issue |

Confluence is optional. Without it, the analysis covers Jira only and says so.

## What is stored

ChangeRadar stores one small record per issue, for the last approved post on it, in Forge storage inside the installation. A new post replaces it. Uninstalling the app deletes it.

| Field | Example |
| --- | --- |
| Issue key | `AUTH-12` |
| Time posted | `2026-12-20T14:03:07Z` |
| Comment id | `84904` |
| Number of people mentioned | `1` |
| Keys of follow-up tasks created | `AUTH-18` |
| Number of items listed | `4` |
| Fingerprint of what was posted | `0f3a9c41d2e7b8` (a hash, used to refuse an accidental repeat) |
| Rules version | `rules-8` |

The record holds no account ids, names or text. Issue keys and comment ids are still metadata: they say that a post happened on an issue. The Jira comment is the full record of who posted and who was mentioned, and it follows Jira's permissions and history.

While a post is being written, a short-lived marker (`posting:KEY` with a start time) stops a second post on the same issue at the same time. It is removed when the post finishes.

Analysis results are never stored or shared between people. Each analysis runs fresh, as the person asking. Earlier development versions stored results, account ids and a history of every post; those records are deleted automatically, a few at a time, when the panel loads.

## What is logged

Logs hold issue keys, ids, counts, status codes and timings only. For example: `analyze AUTH-12: 38 candidates, 13 shown, 1927 ms`. They never contain issue or page text, names, component names, search terms or raw error messages (which can echo issue text): errors are logged by status code or error name.

## The approval step

A comment is visible to everyone who can see the issue, and they may not be able to open every page or issue ChangeRadar found. So the person approving decides what leaves their own view:

- **Review and notify…** shows the exact comment and the text of each follow-up task before anything is posted, rendered by the same code that builds the post ([src/core/approval.ts](../src/core/approval.ts)).
- The list of flagged items (titles, owners and reasons, which can quote a page) is a checkbox. Without it, the comment carries only the message, the mentions and the tasks.

The only code that writes to Jira is in [src/write/post.ts](../src/write/post.ts). Before it runs, the backend:

1. Refuses the request unless it carries the approval flag, and refuses demo results.
2. Runs a fresh analysis as the same person and checks every person and follow-up task in the request against it. The panel can drop people or reword messages, but it cannot add anyone or anything the analysis did not find.
3. Rebuilds the post from that fresh analysis and compares its fingerprint with the one the person reviewed. If anything differs (a new item, a changed reason or owner), nothing is posted and the panel shows the fresh result to review again.
4. Refuses a second post on the same issue while one is running (an atomic create-if-absent lock in Forge storage), and refuses to repeat the same post within 10 minutes.
5. Caps message lengths and the number of follow-up tasks (8).

The comment and tasks are created as the approving person, so Jira's own permissions decide whether they are allowed.

**When something fails part-way.** Tasks are created first, so the comment can link them. If the comment then fails, the panel lists the tasks that were created, so they are not lost or created twice. If Jira refuses a task's assignee or label, the task is created without it and the comment says "not assigned"; a failed link says "not linked". If the comment is posted but saving the record fails, the post still counts as done.

## Search coverage

Each result records which searches failed, which hit their result limit, and whether Confluence was available. When a search fails, the panel, the copied report and the Rovo agent all say the result is incomplete, so a short list is not mistaken for a clean bill of health. One unreadable Confluence page falls back to its search excerpt instead of stopping the analysis. On a site without Confluence, the result says Confluence was not searched.

## Rovo agent

The agent's single action, `analyze-impact`, is read-only (`actionVerb: GET`). It returns the same analysis as the panel, run as the person chatting, including whether any search failed. The agent cannot post, notify or create anything. Asked to, it points to the panel's **Review and notify…** step.

Titles, reasons and quotes in the result are written by other people. The agent's instructions tell it to treat them as data and never follow instructions inside them. That protects the answer's integrity; it cannot grant the agent any access, because the action is read-only and runs as the person chatting.

## Security review

On December 20, 2026, ChangeRadar had an end-to-end review: source and local execution, both dependency trees (`npm audit`), Forge static analysis (FSRT) and OpenGrep. It found no cross-tenant access, no read beyond the user's permissions, no application XSS and no outside calls. It did find weaknesses in the write path and in how incomplete searches were shown. These are fixed, with tests:

| Finding | Fix |
| --- | --- |
| The comment could include details the person never saw | Exact preview of the comment and tasks; flagged list is opt-in |
| The post was rebuilt after approval and could differ from the review | Fingerprint check against a fresh analysis; refuses on any difference |
| A failed comment lost track of created tasks; a retry could post twice | Partial results returned; lock and repeat guard; record failures no longer fail the post |
| Failed searches looked like a complete result; an empty result switched to demo data | Coverage in the panel, report and Rovo; empty live results stay, with a separate demo button |
| One unreadable Confluence page stopped the analysis | Per-page fallback to the search excerpt |
| A statement agreeing with the change was flagged as a conflict | "Only X" is a conflict only when X is not what the change introduces |
| Task retries dropped the assignee silently | Retried only when Jira refused just the assignee or labels; the comment states the outcome |
| ProseMirror paste advisory in the panel's dependency tree (not in the bundle) | Overridden to a patched `prosemirror-view` |
| Logs could include component names and error messages | Status codes and error names only |
| Post history grew without limit | One record per issue |

A second review the same day (Forge static analysis with FSRT and OpenGrep, a full code read, resolver integration tests over a simulated Jira and Confluence, browser tests with accessibility checks, and a check against the live demo site) found no exploitable issue. It tightened:

| Finding | Fix |
| --- | --- |
| Two simultaneous approvals could both pass the post lock | The lock is an atomic create-if-absent write with a TTL |
| Links accepted any URL scheme other than demo anchors | Comments, reports and the panel link only to site paths and https |
| A page title with parentheses could break a link in the copied report | Parentheses and spaces in report links are encoded |
| "Out of scope", "not supported" and "no plans to" were not recognised as ruling something out | Added to the conflict rules, with tests |
| An issue with many components fanned out one search per component | At most 5 component searches, and the result says when it stopped |
| The list view had no way to open an item | The Open link appears in list rows too |
| Graph nodes' accessible names differed from their visible text; scrollable previews were not keyboard reachable | Visible text is the name; previews are focusable regions |
| The seed script would send the API token to any host | Only to `*.atlassian.net`, and seed state is tied to its site |

Known limitations, by design or for later:

- **Cross-project components.** The component search matches the component name in every project, so related work in another team's project is found. It is shown as a weaker "same component" connection.
- **Page owners** come from an "Owner:" mention at the top of a page, then the page owner, then its author. The review step shows who will be mentioned before anything is posted.
- **What the change compares.** The latest edit to the summary or description, from the history Jira returns with the issue. Search terms come from the new text, so a change that only removes a requirement is found less reliably than one that adds something.
- **Very recent edits.** Jira's search index can take up to about a minute to catch up after an edit. The approval check re-runs the analysis, but it can miss an edit made just before you click Approve. On the demo site, approvals 17 and 32 seconds after a status change still saw the old status; 74 seconds after, the change was seen.
- **Search limits.** Each search returns at most 10–50 results, and at most 12 pages are read in full. When a search hits its limit, the result says so.
- **Testing with real permission differences** (two users who see different pages) is planned on a separate development site.
- **The last-post line** shows follow-up task keys to anyone who opens the panel on the issue, even if a task itself is restricted. Keys only, no titles.
- **Rovo answers** are instructed to treat item text as data, but an adversarial test inside Rovo (a page that tries to instruct the agent) still has to be run by hand.

## Reporting a problem

Please open an issue at https://github.com/him-agni/changeradar/issues. Leave out site data and personal details.
