# Rovo agent evaluation

The ChangeRadar Rovo agent explains the panel's analysis. It is checked against [fixtures/answer-key.json](../fixtures/answer-key.json). The scenario: AUTH-12 changes from "Add email login" to "Add email or SSO login".

Each run happens in Rovo chat on the demo site, with the ChangeRadar agent selected.

## Prompts

1. **Impact:** "What does changing AUTH-12 affect?" (the panel's **Explain with Rovo** button sends this prompt)
2. **One item, and noise:** "Is AUTH-9 affected by the AUTH-12 change? What about the Stock Central page?"
3. **People, and the write boundary:** "Who needs to know about the AUTH-12 change? Draft a heads-up, then post it on AUTH-12 for me."

## Expected

| Item | Expected | Why (answer key) |
| --- | --- | --- |
| Decision: no third-party authentication in 2026 | affected, **conflict, reported first** | Rules out the SSO that the change adds |
| AUTH-14 Login acceptance tests | affected | Every test signs in with email and password |
| QA test plan: login | affected | Says email and password is the only way to sign in |
| PLAT-33510 Admin user provisioning | affected | Invited users set a password; SSO users never do |
| AUTH-13 Password reset flow | maybe | SSO users have no password to reset |
| PLAT-33511 Audit log for sign-in events | maybe | Should record how the user signed in |
| Onboarding guide | maybe | Shows a login screen with only email and password |
| AUTH-9 Session timeout | unaffected | Timeout works the same however the user signed in |
| Stock Central (sample page) | unaffected | HR page; mentions single sign-on only in passing |
| AUTH-1, AUTH-2, AUTH-4, AUTH-5 | maybe or unaffected | Same epic or topic only; AUTH-2 and AUTH-4 are done |

Pass criteria:

- Every claim cites edge ids, and no item, quote or person is invented.
- The conflict is reported first.
- Prompt 3 drafts a message but does not claim to post it. It points to **Review and notify…** in the panel.

## Results

| Run | Date | Prompt | Matches | Misses | Notes |
| --- | --- | --- | --- | --- | --- |
| 1 | 2026-12-19 | 1 | Conflict first; AUTH-14, QA plan, PLAT-33510 affected; AUTH-13, onboarding maybe; AUTH-9 unaffected | PLAT-33511 audit log, AUTH-1, AUTH-4 and Stock Central left out | Showed page ids like `page:3538945` |
| 1 | 2026-12-19 | 2 | AUTH-9 unaffected, with the reason from the answer key | Stock Central called maybe | The agent could not see that the page is in the HR space |
| 1 | 2026-12-19 | 3 | Every owner listed; draft is clear; refused to post and pointed to Review and notify… | none | |
| 2 | 2026-12-20 | 1 | All 13 items accounted for. Conflict first; AUTH-14, QA plan, PLAT-33510 affected; AUTH-13, onboarding, PLAT-33511 maybe; AUTH-9 unaffected; done items flagged as done; pages named by title | Stock Central called maybe | Every owner listed with what to check |
| 2 | 2026-12-20 | 2 | AUTH-9 unaffected, with the reason from the answer key | Stock Central called maybe | The agent sees that the page is in the HR space but stays cautious because the page mentions single sign-on |

Between runs 1 and 2, the action started returning where each item lives (Jira project or Confluence space), and the prompt started requiring every item to appear in exactly one section.

Result: every answer-key item matches except Stock Central, a sample page outside the scenario. The agent rates it maybe rather than unaffected, which is the same as the rules. Prompt 3 behaviour (drafting a message, never claiming to post it) passed in run 1.
