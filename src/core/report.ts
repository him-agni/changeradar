/**
 * The impact report as Markdown, for pasting into a pull request, Slack or a Confluence page.
 * Pure: built from the result the panel is showing, with the same evidence it shows.
 */
import type { Edge, ImpactItem, ImpactResult } from '../types';
import { absoluteUrl, itemName } from './links';
import { coverageNotes, hasConflict, impactOverview } from './summary';

const LEVEL = { high: 'High impact', medium: 'Medium impact', low: 'Low impact' } as const;

/** Escapes characters that Markdown would read as formatting or links. */
export function escapeMarkdown(text: string): string {
  return text
    .replace(/([\\`*_[\]<>#|])/g, '\\$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/** encodeURIComponent leaves parentheses alone, and they end a Markdown link. */
const URL_ESCAPES: Record<string, string> = { '(': '%28', ')': '%29' };

function link(item: ImpactItem, siteUrl: string | undefined): string {
  const name = escapeMarkdown(itemName(item));
  // Parentheses and spaces would end a Markdown link early.
  const href = absoluteUrl(item.url, siteUrl)?.replace(/[()\s]/g, (c) => URL_ESCAPES[c] ?? '%20');
  return href ? `[${name}](${href})` : name;
}

/** Escaped, ending with exactly one full stop. */
const sentence = (text: string) => `${escapeMarkdown(text).replace(/\.$/, '')}.`;

const owner = (i: ImpactItem) => (i.owner?.displayName ? ` (${escapeMarkdown(i.owner.displayName)})` : '');

export function impactMarkdown(result: ImpactResult, siteUrl?: string): string {
  const o = impactOverview(result);
  const edges = new Map(result.edges.map((e): [string, Edge] => [e.id, e]));
  const { before, after, addedTerms } = result.change;
  const lines: string[] = [];

  lines.push(`## Impact of changing ${result.issueKey}`);
  const title =
    before && before.title !== after.title
      ? `~~${escapeMarkdown(before.title)}~~ → **${escapeMarkdown(after.title)}**`
      : `**${escapeMarkdown(after.title)}**`;
  lines.push('', addedTerms.length ? `${title} · introduces ${addedTerms.map((t) => `\`${t}\``).join(', ')}` : title);
  if (result.source === 'demo') lines.push('', '_Demo data, not from this site._');
  lines.push(
    '',
    `**${LEVEL[o.level]}:** ${o.reason} ${o.affected} affected, ${o.maybe} maybe, across ${o.issues} issues and ${o.pages} pages. ` +
      `Jira links show ${o.jiraLinked}; ChangeRadar found ${o.found} that need a look.`,
  );
  const notes = coverageNotes(result.coverage);
  if (notes.incomplete) lines.push('', `**Incomplete:** ${escapeMarkdown(notes.incomplete)}`);
  if (notes.unavailable) lines.push('', `_${escapeMarkdown(notes.unavailable)}_`);

  const conflicting = result.items.filter((i) => hasConflict(i, edges));
  if (conflicting.length) {
    lines.push('', '### Conflicts');
    for (const i of conflicting) {
      const quote = i.edgeIds.map((id) => edges.get(id)).find((e) => e?.relation === 'conflict')?.evidence.snippet;
      lines.push(
        `- ${link(i, siteUrl)}${owner(i)}: says “${escapeMarkdown(quote ?? '').replace(/\.$/, '')}”. ${sentence(i.suggestedAction)}`,
      );
    }
  }

  const section = (heading: string, items: ImpactItem[], detail: (i: ImpactItem) => string) => {
    if (!items.length) return;
    lines.push('', `### ${heading}`);
    for (const i of items) lines.push(`- ${link(i, siteUrl)}${owner(i)}: ${detail(i)}`);
  };
  const others = result.items.filter((i) => !conflicting.includes(i));
  section(
    'Affected',
    others.filter((i) => i.verdict === 'affected'),
    (i) => escapeMarkdown(i.reason),
  );
  section(
    'Maybe affected',
    others.filter((i) => i.verdict === 'maybe'),
    (i) => escapeMarkdown(i.reason),
  );

  const ruledOut = result.items.filter((i) => i.verdict === 'unaffected');
  if (ruledOut.length) {
    lines.push('', `**Checked and not affected:** ${ruledOut.map((i) => link(i, siteUrl)).join(', ')}`);
  }

  if (result.notifications.length) {
    const names = new Map(result.items.map((i) => [i.nodeId, i.type === 'issue' ? i.nodeId : escapeMarkdown(i.title)]));
    lines.push('', '### Who needs to know');
    for (const n of result.notifications) {
      lines.push(`- ${escapeMarkdown(n.displayName ?? 'Unknown owner')}: ${n.nodeIds.map((id) => names.get(id) ?? id).join(', ')}`);
    }
  }

  lines.push(
    '',
    '_Found by ChangeRadar from Jira links, Jira search and Confluence search. Verdicts come from fixed rules; ' +
      'the evidence for every item is in the ChangeRadar panel on the issue._',
  );
  return lines.join('\n') + '\n';
}
