/** Text helpers: flatten Jira ADF and Confluence storage format, split sentences, cut snippets. */

export const MAX_TEXT = 4000;
export const MAX_SNIPPET = 300;

interface AdfNode {
  type?: string;
  text?: string;
  content?: AdfNode[];
}

const BLOCK_TYPES = new Set(['paragraph', 'heading', 'listItem', 'blockquote', 'codeBlock', 'tableCell']);

/** Atlassian Document Format to plain text, one line per block. */
export function adfToText(doc: unknown): string {
  if (!doc || typeof doc !== 'object') return typeof doc === 'string' ? doc : '';
  const lines: string[] = [];
  let current = '';
  const walk = (node: AdfNode) => {
    if (node.text) current += node.text;
    node.content?.forEach(walk);
    if (node.type && BLOCK_TYPES.has(node.type) && current.trim()) {
      lines.push(current.trim());
      current = '';
    }
  };
  walk(doc as AdfNode);
  if (current.trim()) lines.push(current.trim());
  return lines.join('\n').slice(0, MAX_TEXT);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Confluence storage format (XHTML) to plain text, one line per block element. */
export function storageToText(html: string): string {
  return html
    .replace(/<(\/p|\/h\d|\/li|br\s*\/?|\/tr|\/blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(\w+);/g, (m, name: string) => ENTITIES[name] ?? m)
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, MAX_TEXT);
}

/** Splits text into sentences and lines, keeping each as written. */
export function sentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

export function snippet(text: string, max = MAX_SNIPPET): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1).trimEnd()}…`;
}

/** Account ids mentioned in Confluence storage format, in order of appearance. */
export function mentionedAccountIds(html: string): string[] {
  return [...html.matchAll(/ri:account-id="([^"]+)"/g)].map((m) => m[1]);
}
