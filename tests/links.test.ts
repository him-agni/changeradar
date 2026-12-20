/** Links put into comments, tasks and reports go only to the site itself or to https pages. */
import { describe, expect, it } from 'vitest';
import { absoluteUrl } from '../src/core/links';
import { hasLink } from '../static/panel/src/labels';
import { escapeMarkdown, impactMarkdown } from '../src/core/report';
import { analyze } from '../src/core/analyze';
import { demoBundle } from '../src/demo/fixtureBundle';

const site = 'https://example.atlassian.net';

describe('absoluteUrl', () => {
  it('prefixes site paths with the site', () => {
    expect(absoluteUrl('/browse/AUTH-1', `${site}/`)).toBe(`${site}/browse/AUTH-1`);
    expect(absoluteUrl('https://example.atlassian.net/wiki/x', undefined)).toBe('https://example.atlassian.net/wiki/x');
  });

  it('never links demo anchors, other schemes, protocol-relative URLs, or a non-https site', () => {
    for (const url of [
      '#demo',
      'javascript:alert(1)',
      'data:text/html,x',
      'http://evil.example',
      '//evil.example/x',
      'browse/AUTH-1',
      '',
    ]) {
      expect(absoluteUrl(url, site), url).toBeUndefined();
    }
    expect(absoluteUrl('/browse/AUTH-1', 'javascript:alert(1)//')).toBeUndefined();
  });
});

describe('hasLink (panel)', () => {
  it('opens only site paths and https links', () => {
    expect(hasLink('/browse/AUTH-1')).toBe(true);
    expect(hasLink('/wiki/spaces/IAM/pages/1')).toBe(true);
    expect(hasLink('https://example.atlassian.net/browse/AUTH-1')).toBe(true);
    for (const url of [undefined, '', '#demo', 'javascript:alert(1)', '//evil.example', 'http://evil.example'])
      expect(hasLink(url)).toBe(false);
  });
});

describe('Markdown report links', () => {
  it('encodes characters that would break a link, and escapes titles', () => {
    const result = analyze(demoBundle(), 'rules');
    const page = result.items.find((i) => i.type === 'page')!;
    page.url = '/wiki/spaces/IAM/pages/1/Plan+(draft) v2';
    page.title = 'Plan](https://evil.example)';
    const md = impactMarkdown(result, site);
    expect(md).toContain(`[${escapeMarkdown(page.title)}](${site}/wiki/spaces/IAM/pages/1/Plan+%28draft%29%20v2)`);
    // The title's "]" is escaped, so it cannot close the link text and start a link of its own.
    expect(md).not.toMatch(/[^\\]\]\(https:\/\/evil/);
  });
});
