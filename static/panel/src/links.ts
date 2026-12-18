import { router } from '@forge/bridge';
import { hasLink } from './labels';

/** Opens a Jira or Confluence URL (relative to the site) in a new tab. Demo URLs are ignored. */
export function openLink(url?: string): void {
  if (hasLink(url)) router.open(url).catch(() => undefined);
}
