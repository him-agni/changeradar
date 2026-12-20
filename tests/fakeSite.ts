/**
 * An in-memory Jira and Confluence site for integration tests. It answers the REST calls ChangeRadar
 * makes (issue with history, JQL search, CQL search, page bodies, user names, comment, task, link)
 * and records every request, so tests can drive the real resolvers end to end without a network.
 *
 * JQL and CQL are matched simply: quoted phrases are looked up in each issue's or page's text,
 * "key in (...)" by key, and "component =" by component name. Enough to exercise the real code paths.
 */
export interface FakeIssue {
  key: string;
  summary: string;
  description: string;
  status?: 'To Do' | 'In Progress' | 'Done';
  assignee?: { accountId: string; displayName: string };
  components?: string[];
  labels?: string[];
  links?: { type: 'Blocks' | 'Relates'; outward?: string; inward?: string }[];
  /** The summary and description before the last edit, for the changelog. */
  oldSummary?: string;
  oldDescription?: string;
}

export interface FakePage {
  id: string;
  title: string;
  body: string;
  ownerId?: string;
  space?: string;
}

export interface Recorded {
  method: string;
  url: string;
  body?: unknown;
}

const json = (status: number, body?: unknown) => ({
  ok: status < 400,
  status,
  json: async () => {
    if (body === undefined) throw new SyntaxError('No body');
    return body;
  },
});

/** Quoted strings in a JQL or CQL query, unescaped, with inner quotes removed. */
function phrases(query: string): string[] {
  const out: string[] = [];
  for (const m of query.matchAll(/"((?:[^"\\]|\\.)*)"/g)) out.push(m[1].replace(/\\(.)/g, '$1').replace(/"/g, '').toLowerCase());
  return out.filter(Boolean);
}

const STATUS_CATEGORY = { 'To Do': 'new', 'In Progress': 'indeterminate', Done: 'done' } as const;

export class FakeSite {
  issues = new Map<string, FakeIssue>();
  pages = new Map<string, FakePage>();
  users = new Map<string, string>();
  requests: Recorded[] = [];
  /** Failure switches. */
  confluence: 'ok' | 'absent' = 'ok';
  failJql?: RegExp;
  failComment?: number;
  rejectAssignee = false;
  private nextKey = 100;
  private nextComment = 9000;

  constructor(issues: FakeIssue[], pages: FakePage[], users: Record<string, string>) {
    for (const i of issues) this.issues.set(i.key, i);
    for (const p of pages) this.pages.set(p.id, p);
    for (const [id, name] of Object.entries(users)) this.users.set(id, name);
  }

  writes(): Recorded[] {
    return this.requests.filter((r) => r.method !== 'GET');
  }

  private toJira(i: FakeIssue, withHistory = false) {
    const status = i.status ?? 'In Progress';
    return {
      key: i.key,
      fields: {
        summary: i.summary,
        description: {
          type: 'doc',
          version: 1,
          content: [{ type: 'paragraph', content: [{ type: 'text', text: i.description }] }],
        },
        status: { name: status, statusCategory: { key: STATUS_CATEGORY[status] } },
        assignee: i.assignee ?? null,
        components: (i.components ?? []).map((name) => ({ name })),
        project: { key: i.key.split('-')[0] },
        updated: '2026-12-18T12:00:00.000+0000',
        labels: i.labels ?? [],
        issuelinks: (i.links ?? []).map((l) => ({
          type: {
            name: l.type,
            inward: l.type === 'Blocks' ? 'is blocked by' : 'relates to',
            outward: l.type === 'Blocks' ? 'blocks' : 'relates to',
          },
          ...(l.outward ? { outwardIssue: { key: l.outward } } : {}),
          ...(l.inward ? { inwardIssue: { key: l.inward } } : {}),
        })),
      },
      ...(withHistory && (i.oldSummary || i.oldDescription)
        ? {
            changelog: {
              histories: [
                {
                  created: '2026-12-18T11:00:00.000+0000',
                  items: [
                    ...(i.oldSummary ? [{ field: 'summary', fromString: i.oldSummary }] : []),
                    ...(i.oldDescription ? [{ field: 'description', fromString: i.oldDescription }] : []),
                  ],
                },
              ],
            },
          }
        : {}),
    };
  }

  private text(i: FakeIssue) {
    return `${i.summary}\n${i.description}`.toLowerCase();
  }

  private jql(query: string): FakeIssue[] {
    if (this.failJql?.test(query)) throw Object.assign(new Error('fail'), { status: 500 });
    const exclude = /key != ([A-Z]+-\d+)/.exec(query)?.[1];
    const all = [...this.issues.values()].filter((i) => i.key !== exclude);
    const keyIn = /key in \(([^)]*)\)/.exec(query);
    if (keyIn) return all.filter((i) => keyIn[1].split(',').includes(i.key));
    const component = /component = "([^"]+)"/.exec(query);
    if (component) return all.filter((i) => i.components?.includes(component[1]) && i.status !== 'Done');
    if (/parent = /.test(query)) return [];
    const wanted = phrases(query);
    return all.filter((i) => wanted.some((p) => this.text(i).includes(p)));
  }

  private cql(query: string) {
    const wanted = phrases(query.replace(/^type = page AND /, ''));
    return [...this.pages.values()]
      .filter((p) => wanted.some((w) => `${p.title}\n${p.body}`.toLowerCase().includes(w)))
      .map((p) => ({
        content: { id: p.id, type: 'page', title: p.title, _links: { webui: `/spaces/${p.space ?? 'IAM'}/pages/${p.id}` } },
        excerpt: p.body.slice(0, 120),
        lastModified: '2026-12-18T12:00:00.000Z',
        resultGlobalContainer: { title: p.space ?? 'IAM' },
      }));
  }

  /** Stands in for api.asUser().requestJira. */
  requestJira = async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(init.body) : undefined;
    this.requests.push({ method, url, body });
    const path = url.split('?')[0];
    const query = decodeURIComponent(url.split('?')[1] ?? '');

    if (method === 'GET' && path.startsWith('/rest/api/3/issue/createmeta/')) {
      return json(200, {
        issueTypes: [
          { id: '10001', name: 'Task' },
          { id: '10002', name: 'Sub-task', subtask: true },
        ],
      });
    }
    const issue = /^\/rest\/api\/3\/issue\/([A-Z]+-\d+)$/.exec(path);
    if (method === 'GET' && issue) {
      const i = this.issues.get(issue[1]);
      return i ? json(200, this.toJira(i, true)) : json(404, { errorMessages: ['Issue does not exist'] });
    }
    if (method === 'GET' && path === '/rest/api/3/search/jql') {
      const jql = /jql=(.*?)&maxResults=/.exec(query)?.[1] ?? '';
      const max = Number(/maxResults=(\d+)/.exec(query)?.[1] ?? 50);
      try {
        return json(200, {
          issues: this.jql(jql)
            .slice(0, max)
            .map((i) => this.toJira(i)),
        });
      } catch {
        return json(500, { errorMessages: ['Search failed'] });
      }
    }
    if (method === 'GET' && path === '/rest/api/3/user/bulk') {
      const ids = [...query.matchAll(/accountId=([^&]+)/g)].map((m) => m[1]);
      return json(200, {
        values: ids.filter((id) => this.users.has(id)).map((id) => ({ accountId: id, displayName: this.users.get(id) })),
      });
    }
    const comment = /^\/rest\/api\/3\/issue\/([A-Z]+-\d+)\/comment$/.exec(path);
    if (method === 'POST' && comment) {
      if (this.failComment) return json(this.failComment, { errorMessages: ['No permission'] });
      return json(201, { id: String(this.nextComment++) });
    }
    if (method === 'POST' && path === '/rest/api/3/issue') {
      if (this.rejectAssignee && body?.fields?.assignee) return json(400, { errors: { assignee: 'User cannot be assigned' } });
      const key = `${body.fields.project.key}-${this.nextKey++}`;
      this.issues.set(key, {
        key,
        summary: body.fields.summary,
        description: 'follow-up',
        labels: body.fields.labels,
        assignee: body.fields.assignee ? { accountId: body.fields.assignee.accountId, displayName: '' } : undefined,
      });
      return json(201, { key });
    }
    if (method === 'POST' && path === '/rest/api/3/issueLink') return json(201);
    return json(404, { errorMessages: [`Fake site has no ${method} ${path}`] });
  };

  /** Stands in for api.asUser().requestConfluence. */
  requestConfluence = async (url: string, init?: { method?: string }) => {
    const method = init?.method ?? 'GET';
    this.requests.push({ method, url });
    if (this.confluence === 'absent') return json(404);
    const path = url.split('?')[0];
    if (path === '/wiki/rest/api/search') {
      const cql = decodeURIComponent(/cql=(.*?)&limit=/.exec(url)?.[1] ?? '');
      return json(200, { results: this.cql(cql) });
    }
    const page = /^\/wiki\/api\/v2\/pages\/(\w+)$/.exec(path);
    if (page) {
      const p = this.pages.get(page[1]);
      if (!p) return json(404);
      const owner = p.ownerId ? `<p><strong>Owner:</strong> <ac:link><ri:user ri:account-id="${p.ownerId}" /></ac:link></p>` : '';
      return json(200, {
        title: p.title,
        authorId: p.ownerId,
        body: { storage: { value: `${owner}<p>${p.body}</p>` } },
        _links: { webui: `/spaces/${p.space ?? 'IAM'}/pages/${p.id}` },
      });
    }
    return json(404);
  };
}

/** A small version of the demo story: a login change, its test work, a conflicting decision and noise. */
export function loginSite(): FakeSite {
  const qa = { accountId: 'acc-qa', displayName: 'Quinn QA' };
  const dev = { accountId: 'acc-dev', displayName: 'Dana Dev' };
  return new FakeSite(
    [
      {
        key: 'AUTH-12',
        summary: 'Add email or SSO login',
        oldSummary: 'Add email login',
        oldDescription: 'Users can sign in with email and password.',
        description: 'Users can sign in with email and password, or with SSO through SAML.',
        assignee: { accountId: 'acc-pm', displayName: 'Pat PM' },
        components: ['Identity'],
        links: [
          { type: 'Blocks', outward: 'AUTH-14' },
          { type: 'Relates', outward: 'AUTH-9' },
        ],
      },
      {
        key: 'AUTH-14',
        summary: 'Login acceptance tests',
        description: 'Test that users sign in with email and password.',
        assignee: qa,
        links: [{ type: 'Blocks', inward: 'AUTH-12' }],
      },
      {
        key: 'AUTH-9',
        summary: 'Session timeout after inactivity',
        description: 'Sessions expire after 30 minutes of inactivity.',
        assignee: dev,
      },
      {
        key: 'PLAT-41',
        summary: 'Admin user provisioning',
        description: 'Every new user sets an email and password at first login.',
        assignee: dev,
        components: ['Identity'],
      },
      { key: 'MKT-3', summary: 'Spring campaign', description: 'Banner colours for the spring sale.', status: 'To Do' },
    ],
    [
      {
        id: '501',
        title: 'Decision: no third-party authentication',
        body: 'We will not integrate third-party identity providers in 2026. SSO is out of scope.',
        ownerId: 'acc-arch',
      },
      { id: '502', title: 'Office plants', body: 'Water the plants on Fridays.' },
    ],
    { 'acc-arch': 'Avery Architect' },
  );
}
