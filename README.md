# ChangeRadar

**Before you change a requirement, see exactly what you will break and who needs to know.**

ChangeRadar is a Forge app for Jira. Open an issue, click **Analyze impact**, and see which Jira work, Confluence pages and people the change touches, with the evidence behind each claim. Then review and approve a drafted comment that @mentions the owners.

Built for Atlassian Codegeist 2026.

> Work in progress. Install steps and judge instructions will be added before submission.

## Development

```bash
npm install
npm --prefix static/panel install
npm run build:panel
forge deploy
forge install
```

## License

MIT
