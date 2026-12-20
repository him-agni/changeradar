/**
 * Loads the ChangeRadar demo story (fixtures/seed.json) into a Jira + Confluence site.
 *
 * Usage (Node 24 runs TypeScript directly):
 *   SEED_SITE=your-site.atlassian.net node scripts/seed.ts
 *
 * Credentials come from SEED_EMAIL / SEED_API_TOKEN, falling back to FORGE_EMAIL / FORGE_API_TOKEN.
 * They are only sent to the site in the Authorization header and are never printed.
 *
 * Re-runnable: progress is saved in fixtures/.seed-state.json, and anything already created is skipped.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// ---------- fixture types ----------

interface SeedIssue {
  id: string;
  project: string;
  type: string;
  summary: string;
  description: string[];
  assignee?: string;
  reporter?: string;
  components?: string[];
  epic?: string;
  status?: string;
  changeAfterCreate?: { summary: string; description: string[] };
}
interface SeedPage {
  id: string;
  title: string;
  owner: string;
  body: [string, string][];
}
interface Seed {
  people: Record<string, string>;
  projects: { key: string; name?: string; create: boolean; lead?: string; components: string[] }[];
  issues: SeedIssue[];
  links: { type: string; from: string; to: string }[];
  space: { key: string; name: string; description: string };
  pages: SeedPage[];
}
interface SeedState {
  accounts: Record<string, string>;
  issues: Record<string, string>;
  links: string[];
  changed: string[];
  spaceId?: string;
  pages: Record<string, string>;
  /** The site this state belongs to: ids from one site are meaningless on another. */
  site?: string;
}

// ---------- setup ----------

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const statePath = join(root, 'fixtures', '.seed-state.json');
const seed: Seed = JSON.parse(readFileSync(join(root, 'fixtures', 'seed.json'), 'utf8'));
const state: SeedState = existsSync(statePath)
  ? JSON.parse(readFileSync(statePath, 'utf8'))
  : { accounts: {}, issues: {}, links: [], changed: [], pages: {} };

const site = process.env.SEED_SITE;
const email = process.env.SEED_EMAIL ?? process.env.FORGE_EMAIL;
const token = process.env.SEED_API_TOKEN ?? process.env.FORGE_API_TOKEN;
if (!site || !email || !token) {
  console.error('Set SEED_SITE, and SEED_EMAIL + SEED_API_TOKEN (or FORGE_EMAIL + FORGE_API_TOKEN).');
  process.exit(1);
}
const host = site.replace(/^https?:\/\//, '').replace(/\/$/, '');
// The API token goes only to an Atlassian Cloud site.
if (!/^[a-z0-9][a-z0-9-]*\.atlassian\.net$/.test(host)) {
  console.error(`SEED_SITE must be an Atlassian Cloud host such as your-site.atlassian.net, not "${host}".`);
  process.exit(1);
}
if (state.site && state.site !== host) {
  console.error(`fixtures/.seed-state.json belongs to ${state.site}. Move it aside to seed ${host}.`);
  process.exit(1);
}
state.site = host;
const base = `https://${host}`;
const auth = `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`;

function saveState() {
  writeFileSync(statePath, JSON.stringify(state, null, 2) + '\n');
}

/** Calls the site's REST API. Throws with status and response text on failure. */
async function call<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(base + path, {
    method,
    headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`${method} ${path} -> ${res.status}: ${text.slice(0, 500)}`);
  }
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Like call(), but returns undefined on 404 instead of throwing. */
async function find<T>(path: string): Promise<T | undefined> {
  try {
    return await call<T>('GET', path);
  } catch (e) {
    if (String(e).includes('-> 404')) return undefined;
    throw e;
  }
}

// ---------- content builders ----------

/** Plain paragraphs to Atlassian Document Format (Jira descriptions). */
function adf(paragraphs: string[]) {
  return {
    type: 'doc',
    version: 1,
    content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
  };
}

const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Page body blocks to Confluence storage format, with an owner mention at the top. */
function storage(page: SeedPage, ownerAccountId: string): string {
  let html = `<p><strong>Owner:</strong> <ac:link><ri:user ri:account-id="${ownerAccountId}" /></ac:link></p>`;
  let inList = false;
  for (const [tag, text] of page.body) {
    if (tag === 'li' && !inList) {
      html += '<ul>';
      inList = true;
    }
    if (tag !== 'li' && inList) {
      html += '</ul>';
      inList = false;
    }
    html += `<${tag}>${escapeXml(text)}</${tag}>`;
  }
  if (inList) html += '</ul>';
  return html;
}

// ---------- steps ----------

async function resolvePeople() {
  for (const [role, displayName] of Object.entries(seed.people)) {
    if (state.accounts[role]) continue;
    const users = await call<{ accountId: string; displayName: string; accountType: string }[]>(
      'GET',
      `/rest/api/3/user/search?query=${encodeURIComponent(displayName)}&maxResults=20`,
    );
    const match = users.find((u) => u.displayName === displayName && u.accountType === 'atlassian');
    if (!match) throw new Error(`No user named "${displayName}" (role ${role}) on this site`);
    state.accounts[role] = match.accountId;
  }
  saveState();
  console.log(`People: ${Object.keys(state.accounts).length} resolved`);
}

async function ensureProjects() {
  for (const p of seed.projects) {
    const existing = await find(`/rest/api/3/project/${p.key}`);
    if (!existing) {
      if (!p.create) throw new Error(`Project ${p.key} does not exist and is not marked create`);
      await call('POST', '/rest/api/3/project', {
        key: p.key,
        name: p.name,
        projectTypeKey: 'software',
        projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-scrum-classic',
        leadAccountId: state.accounts[p.lead ?? 'pm'],
        assigneeType: 'UNASSIGNED',
      });
      console.log(`Project ${p.key}: created`);
    }
    const components = await call<{ name: string }[]>('GET', `/rest/api/3/project/${p.key}/components`);
    for (const name of p.components) {
      if (!components.some((c) => c.name === name)) {
        await call('POST', '/rest/api/3/component', { name, project: p.key });
        console.log(`Component ${p.key}/${name}: created`);
      }
    }
  }
}

async function transition(key: string, target: string) {
  const { transitions } = await call<{ transitions: { id: string; to: { name: string } }[] }>(
    'GET',
    `/rest/api/3/issue/${key}/transitions`,
  );
  const t = transitions.find((x) => x.to.name.toLowerCase() === target.toLowerCase());
  if (!t) {
    console.warn(`  ! ${key}: no transition to "${target}" (have: ${transitions.map((x) => x.to.name).join(', ')})`);
    return;
  }
  await call('POST', `/rest/api/3/issue/${key}/transitions`, { transition: { id: t.id } });
}

async function createIssues() {
  for (const issue of seed.issues) {
    if (state.issues[issue.id]) continue;
    const fields: Record<string, unknown> = {
      project: { key: issue.project },
      issuetype: { name: issue.type },
      summary: issue.summary,
      description: adf(issue.description),
    };
    if (issue.assignee) fields.assignee = { accountId: state.accounts[issue.assignee] };
    if (issue.reporter) fields.reporter = { accountId: state.accounts[issue.reporter] };
    if (issue.components?.length) fields.components = issue.components.map((name) => ({ name }));
    if (issue.epic) fields.parent = { key: state.issues[issue.epic] };

    const created = await call<{ key: string }>('POST', '/rest/api/3/issue', { fields });
    state.issues[issue.id] = created.key;
    saveState();
    if (issue.status && issue.status !== 'To Do') await transition(created.key, issue.status);
    console.log(`Issue ${issue.id}: ${created.key}`);
  }
}

/** Edits issues after creation so Jira records the change in the changelog (the "before" text). */
async function applyChanges() {
  for (const issue of seed.issues) {
    if (!issue.changeAfterCreate || state.changed.includes(issue.id)) continue;
    const key = state.issues[issue.id];
    await call('PUT', `/rest/api/3/issue/${key}`, {
      fields: {
        summary: issue.changeAfterCreate.summary,
        description: adf(issue.changeAfterCreate.description),
      },
    });
    state.changed.push(issue.id);
    saveState();
    console.log(`Changed ${key}: "${issue.summary}" -> "${issue.changeAfterCreate.summary}"`);
  }
}

async function createLinks() {
  for (const link of seed.links) {
    const id = `${link.type}:${link.from}:${link.to}`;
    if (state.links.includes(id)) continue;
    // Jira's create-link API is counter-intuitive: inwardIssue is the issue that gets the OUTWARD verb.
    // So "AUTH-12 blocks AUTH-14" needs inwardIssue = AUTH-12, outwardIssue = AUTH-14 (verified on the site).
    await call('POST', '/rest/api/3/issueLink', {
      type: { name: link.type },
      inwardIssue: { key: state.issues[link.from] },
      outwardIssue: { key: state.issues[link.to] },
    });
    state.links.push(id);
    saveState();
    console.log(`Link: ${state.issues[link.from]} ${link.type} ${state.issues[link.to]}`);
  }
}

async function ensureSpace() {
  if (state.spaceId) return;
  const { results } = await call<{ results: { id: string }[] }>('GET', `/wiki/api/v2/spaces?keys=${seed.space.key}`);
  if (results.length === 0) {
    await call('POST', '/wiki/rest/api/space', {
      key: seed.space.key,
      name: seed.space.name,
      description: { plain: { value: seed.space.description, representation: 'plain' } },
    });
    console.log(`Space ${seed.space.key}: created`);
  }
  const again = await call<{ results: { id: string }[] }>('GET', `/wiki/api/v2/spaces?keys=${seed.space.key}`);
  state.spaceId = again.results[0].id;
  saveState();
}

async function createPages() {
  for (const page of seed.pages) {
    if (state.pages[page.id]) continue;
    const created = await call<{ id: string }>('POST', '/wiki/api/v2/pages', {
      spaceId: state.spaceId,
      status: 'current',
      title: page.title,
      body: { representation: 'storage', value: storage(page, state.accounts[page.owner]) },
    });
    state.pages[page.id] = created.id;
    saveState();
    console.log(`Page ${page.id}: ${created.id}`);
  }
}

/** Confirms the planted links point the right way, and that the change landed on AUTH-12. */
async function verify() {
  const changedKey = state.issues['auth-sso'];
  if (changedKey !== 'AUTH-12') console.warn(`  ! The changed issue is ${changedKey}, not AUTH-12`);
  const data = await call<{
    fields: {
      summary: string;
      issuelinks: {
        type: { outward: string; inward: string };
        outwardIssue?: { key: string };
        inwardIssue?: { key: string };
      }[];
    };
  }>('GET', `/rest/api/3/issue/${changedKey}?fields=summary,issuelinks`);
  console.log(`\n${changedKey}: ${data.fields.summary}`);
  for (const l of data.fields.issuelinks) {
    const line = l.outwardIssue ? `${l.type.outward} ${l.outwardIssue.key}` : `${l.type.inward} ${l.inwardIssue?.key}`;
    console.log(`  ${line}`);
  }
}

async function main() {
  console.log(`Seeding ${base}`);
  await resolvePeople();
  await ensureProjects();
  await createIssues();
  await applyChanges();
  await createLinks();
  await ensureSpace();
  await createPages();
  await verify();
  console.log('\nDone. Keys and ids saved in fixtures/.seed-state.json');
}

main().catch((e) => {
  console.error(String(e));
  process.exit(1);
});
