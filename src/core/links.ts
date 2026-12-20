/** Links and names for items, shared by the Jira comment and the Markdown report. */
import type { ImpactItem } from '../types';

/**
 * An absolute URL for an item link, or undefined when there is none to give: demo items ("#demo")
 * and relative links with no site URL to resolve them against.
 */
export function absoluteUrl(url: string | undefined, siteUrl: string | undefined): string | undefined {
  if (!url) return undefined;
  // Item URLs are site paths; anything else (demo "#" links, other schemes) is never linked.
  if (/^https:\/\//.test(url)) return url;
  if (!url.startsWith('/') || url.startsWith('//')) return undefined;
  return siteUrl && /^https:\/\//.test(siteUrl) ? `${siteUrl.replace(/\/$/, '')}${url}` : undefined;
}

/** "AUTH-14 Login acceptance tests" for issues, the title for pages. */
export const itemName = (i: ImpactItem) => (i.type === 'issue' ? `${i.nodeId} ${i.title}` : i.title);
