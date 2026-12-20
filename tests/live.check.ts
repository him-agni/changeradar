/**
 * Live check (not part of `npm test`): runs the real retrieval and analysis against a site, with
 * @forge/api's asUser() replaced by fetch + an API token. Used to tune rules on real data.
 *
 *   SEED_SITE=your-site.atlassian.net npx vitest run --config vitest.live.config.mts
 *
 * Uses SEED_EMAIL/SEED_API_TOKEN or FORGE_EMAIL/FORGE_API_TOKEN. Prints ids, verdicts and reasons.
 */
import { describe, expect, it, vi } from 'vitest';

const site = process.env.SEED_SITE ?? '';
const email = process.env.SEED_EMAIL ?? process.env.FORGE_EMAIL ?? '';
const token = process.env.SEED_API_TOKEN ?? process.env.FORGE_API_TOKEN ?? '';
// The API token goes only to an Atlassian Cloud site.
if (site && !/^[a-z0-9][a-z0-9-]*\.atlassian\.net$/.test(site)) throw new Error('SEED_SITE must look like your-site.atlassian.net');
const base = `https://${site}`;
const auth = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;

vi.mock('@forge/api', async (importOriginal) => {
  const real = await importOriginal<typeof import('@forge/api')>();
  const request = (r: { value: string }) => fetch(base + r.value, { headers: { Authorization: auth, Accept: 'application/json' } });
  const client = { requestJira: request, requestConfluence: request };
  return { ...real, default: { ...real.default, asUser: () => client, asApp: () => client } };
});

const { getChange, retrieve } = await import('../src/retrieval/retrieve');
const { analyze } = await import('../src/core/analyze');
const { forAgent } = await import('../src/core/agentView');

describe.skipIf(!site || !token)('live analysis', () => {
  it('analyzes AUTH-12 on the seeded site', async () => {
    const started = Date.now();
    const { change, raw } = await getChange('AUTH-12');
    const bundle = await retrieve(change, raw);
    const result = analyze(bundle);
    console.log(`\n${result.summary}\n${Date.now() - started} ms; ${bundle.notes.join('; ')}`);
    console.log(`before: ${change.before?.title} | added terms: ${result.change.addedTerms.join(', ')}`);
    console.table(
      result.items.map((i) => ({
        id: i.nodeId.startsWith('page:') ? `page ${i.title.slice(0, 30)}` : i.nodeId,
        verdict: i.verdict,
        score: i.prescore,
        owner: i.owner?.displayName ?? '-',
        reason: i.reason.slice(0, 90),
      })),
    );
    expect(result.items.length).toBeGreaterThan(0);
  }, 60_000);

  it('meets the answer key and the evidence rules on the live site', async () => {
    const { readFileSync } = await import('node:fs');
    const key = JSON.parse(readFileSync('fixtures/answer-key.json', 'utf8')) as { items: { id: string; verdict: string; how: string }[] };
    const seeded = JSON.parse(readFileSync('fixtures/.seed-state.json', 'utf8')) as { issues: Record<string, string>; pages: Record<string, string> };
    const liveId = (id: string) => seeded.issues[id] ?? (seeded.pages[id] ? `page:${seeded.pages[id]}` : id);

    const { change, raw } = await getChange('AUTH-12');
    const result = analyze(await retrieve(change, raw));
    const verdictOf = (id: string) => result.items.find((i) => i.nodeId === liveId(id))?.verdict ?? 'not shown';
    const misses = key.items.filter((i) => verdictOf(i.id) !== (i.how === 'none' ? 'not shown' : i.verdict)).map((i) => `${i.id}: ${verdictOf(i.id)}`);
    expect(misses).toEqual([]);

    const edges = new Map(result.edges.map((e) => [e.id, e]));
    for (const item of result.items) {
      expect(item.edgeIds.length, item.nodeId).toBeGreaterThan(0);
      for (const id of item.edgeIds) expect(edges.get(id)!.evidence.snippet.length, id).toBeLessThanOrEqual(300);
      expect(item.url, item.nodeId).toMatch(/^\/(browse|wiki)\//);
      expect(item.title, 'own follow-up task shown').not.toMatch(/^Check .* against the AUTH-12 change$/);
    }
    expect(result.coverage.failed).toEqual([]);
    expect(result.coverage.unavailable).toEqual([]);
  }, 60_000);

  // AGENT_OUT=path writes what the Rovo agent's action would return, to compare with fixtures/answer-key.json.
  it.skipIf(!process.env.AGENT_OUT)(
    'writes the agent payload for AUTH-12',
    async () => {
      const { change, raw } = await getChange('AUTH-12');
      const payload = forAgent(analyze(await retrieve(change, raw)));
      const { writeFileSync } = await import('node:fs');
      writeFileSync(process.env.AGENT_OUT!, JSON.stringify(payload, null, 2));
      expect(payload.items.length).toBeGreaterThan(0);
    },
    60_000,
  );
});
