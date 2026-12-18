# ChangeRadar: guidance for coding agents

ChangeRadar is an Atlassian Forge app for Codegeist 2026 (Apps for Software Teams, Best Agents bonus).
Pitch: before you change a requirement, see exactly what you will break and who needs to know.

## Architecture rules

- **Custom UI, not UI Kit.** The panel needs an interactive graph (React Flow), which UI Kit cannot render. Frontend: `static/panel` (Vite + React 19 + TypeScript). Build output `static/panel/build` is what the manifest serves.
- **Backend is TypeScript** in `src/`. Forge's default packaging compiles it; no manual bundler.
- **Retrieval is deterministic.** No Forge LLM module. The panel's verdicts and reasons are rule-based and must cite evidence. AI explanation comes from the Rovo agent (`rovo:agent` + read-only `action`), opened from the panel with `rovo.open()`.
- **Every claim carries evidence.** Nodes and edges record their source (Jira link, JQL, Confluence CQL) and a snippet of at most 300 characters. Never show an item without at least one edge.
- **Writes only after explicit approval.** The only write path is the approval step (Jira comment with @mentions, optional follow-up tasks). The resolver refuses a write without the approval flag. Rovo actions stay read-only (`actionVerb: GET`).
- **As the user.** Product REST calls use `api.asUser()` so Jira and Confluence permissions apply.
- **No egress.** No external fetches. Never log issue or page text, only ids and counts.
- **Demo mode** must work with no Jira data, no Confluence and no Rovo, from the same fixture the tests use.

## Forge workflow

- Jira is the required product; Confluence is optional (`app.compatibility`). Install into both.
- Validate manifest changes with `forge lint`. Scope or permission changes need deploy and then `forge install --upgrade`.
- Rebuild the panel (`npm run build:panel`) before `forge deploy`.
- Deploy to `development` unless told otherwise. Never deploy with `--no-verify`.
- Use the Forge MCP docs tools for current module syntax, scopes and APIs rather than memory.

## Tests

- `npm test` runs vitest against the demo fixture and answer key. On Windows, run it from `C:\dev\ChangeRadar` with an uppercase drive letter: a lowercase `c:` path loads vitest twice and fails with "Cannot read properties of undefined (reading 'config')".
