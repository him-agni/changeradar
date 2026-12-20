/**
 * The panel in a browser: every state a user can reach, the review-and-post flows including refusals,
 * copying the report, the full-screen graph, keyboard use, narrow widths and accessibility.
 * Backend answers come from preview/bridge.ts, chosen with query options.
 */
import { expect, test, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

/** Console messages the stand-in bridge writes for router.open and rovo.open. */
function bridgeCalls(page: Page) {
  const calls: string[] = [];
  page.on('console', (m) => {
    if (/^(router|rovo)\.open/.test(m.text())) calls.push(m.text());
  });
  return calls;
}

async function analyze(page: Page, query = '') {
  await page.goto(`/?${query}`);
  await page.getByRole('button', { name: 'Analyze impact' }).click();
  await expect(page.getByLabel('Impact summary')).toBeVisible();
}

async function demo(page: Page, query = '') {
  await page.goto(`/?${query}`);
  await page.getByRole('button', { name: 'Use demo data' }).click();
  await expect(page.getByLabel('Impact summary')).toBeVisible();
}

const node = (page: Page, text: string) => page.locator('.radar-node', { hasText: text });

test.describe('analysis', () => {
  test('idle state explains what happens before anything runs', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('see what it will break and who needs to know')).toBeVisible();
    await expect(page.getByText('Nothing is posted until you approve it.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Explain with Rovo' })).toBeEnabled();
  });

  test('without Rovo the explain button is off and says why', async ({ page }) => {
    await page.goto('/?rovo=off');
    const rovo = page.getByRole('button', { name: 'Explain with Rovo' });
    await expect(rovo).toBeDisabled();
    await expect(rovo).toHaveAttribute('title', 'Rovo is not enabled on this site');
  });

  test('demo data shows the summary, the graph and who needs to know, labelled as demo', async ({ page }) => {
    await demo(page);
    await expect(page.getByText('Demo data', { exact: true })).toBeVisible();
    const strip = page.getByLabel('Impact summary');
    await expect(strip.getByText('High impact')).toBeVisible();
    await expect(strip.locator('.tile').first()).toContainText('linked in Jira3');
    await expect(strip.locator('.tile.found')).toContainText('found by ChangeRadar13');
    await expect(page.locator('.radar-node')).toHaveCount(14);
    await expect(page.getByRole('heading', { name: 'Who needs to know (7)' })).toBeVisible();
  });

  test('a node opens its evidence; each quote is at most 300 characters; the drawer closes', async ({ page }) => {
    const calls = bridgeCalls(page);
    await analyze(page);
    await node(page, 'AUTH-14').click();
    const drawer = page.getByRole('complementary', { name: 'Evidence' });
    await expect(drawer).toContainText('Login acceptance tests');
    for (const quote of await drawer.locator('blockquote, .snippet, q').allInnerTexts()) expect(quote.length).toBeLessThanOrEqual(300);
    await drawer.getByRole('button', { name: /Open AUTH-14/ }).click();
    await expect.poll(() => calls).toContain('router.open /browse/AUTH-14');
    await drawer.getByRole('button', { name: 'Close evidence' }).click();
    await expect(drawer).toBeHidden();
  });

  test('graph nodes work from the keyboard', async ({ page }) => {
    await analyze(page);
    await node(page, 'PLAT-41').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('complementary', { name: 'Evidence' })).toContainText('Admin user provisioning');
  });

  test('the list view has one row per item and expands with the keyboard', async ({ page }) => {
    await analyze(page);
    await page.getByRole('tab', { name: 'List' }).click();
    const rows = page.locator('.row-head');
    await expect(rows).toHaveCount(14);
    await rows.first().focus();
    await page.keyboard.press('Enter');
    await expect(rows.first()).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('.row.open').getByRole('button', { name: /^Open AUTH-14/ })).toBeVisible();
  });

  test('a live result with nothing connected stays live and offers the demo separately', async ({ page }) => {
    await page.goto('/?live=empty');
    await page.getByRole('button', { name: 'Analyze impact' }).click();
    await expect(page.getByText('Nothing on this site connects to AUTH-12 yet')).toBeVisible();
    await expect(page.getByText('Demo data', { exact: true })).toBeHidden();
    await page.getByRole('button', { name: 'See the demo story' }).click();
    await expect(page.getByText('Demo data', { exact: true })).toBeVisible();
  });

  test('failed searches are shown as incomplete, in the warning and the summary', async ({ page }) => {
    await analyze(page, 'live=partial');
    await expect(page.locator('.notice.warning')).toContainText(
      'Incomplete. Some searches failed, so items may be missing: Jira component search',
    );
    await expect(page.getByLabel('Impact summary')).toContainText('Some searches failed, so there may be more.');
  });

  test('a failed analysis says so and offers a retry and the demo', async ({ page }) => {
    await page.goto('/?live=error');
    await page.getByRole('button', { name: 'Analyze impact' }).click();
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('The analysis failed');
    await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible();
    await alert.getByRole('button', { name: 'Use demo data' }).click();
    await expect(page.getByText('Demo data', { exact: true })).toBeVisible();
  });

  test('the last post is shown with counts only', async ({ page }) => {
    await analyze(page, 'lastpost=sample');
    await expect(page.getByText(/Last notified .*: 2 people mentioned, follow-ups AUTH-16\./)).toBeVisible();
  });

  test('Explain with Rovo opens the ChangeRadar agent about this issue', async ({ page }) => {
    const calls = bridgeCalls(page);
    await page.goto('/');
    await page.getByRole('button', { name: 'Explain with Rovo' }).click();
    await expect.poll(() => calls.join('\n')).toContain('rovo.open');
  });
});

test.describe('copy report', () => {
  test('copies the Markdown report', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await demo(page);
    await page.getByRole('button', { name: 'Copy report' }).click();
    await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
    // The Windows clipboard stores line breaks as CRLF.
    const text = (await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n');
    expect(text.startsWith('## Impact of changing AUTH-12\n')).toBe(true);
    expect(text).toContain('### Conflicts');
    expect(text).not.toContain('](#');
  });

  test('falls back to a selected text box when the clipboard is blocked', async ({ page }) => {
    await demo(page, 'copy=blocked');
    await page.getByRole('button', { name: 'Copy report' }).click();
    const box = page.getByLabel('Impact report as Markdown');
    await expect(box).toBeVisible();
    await expect(box).toBeFocused();
    expect(await box.evaluate((el: HTMLTextAreaElement) => el.selectionEnd - el.selectionStart)).toBeGreaterThan(1000);
  });
});

test.describe('review and notify', () => {
  const preview = (page: Page) => page.getByLabel('Comment preview');

  test('the preview is exactly what the choices make it', async ({ page }) => {
    await analyze(page);
    await page.getByRole('button', { name: 'Review and notify…' }).click();
    await expect(preview(page)).toContainText('@Cassi Owens');
    await expect(preview(page)).toContainText('What ChangeRadar flagged');

    await page.getByRole('checkbox', { name: '@Cassi Owens' }).uncheck();
    await expect(preview(page)).not.toContainText('@Cassi Owens');

    await page.getByRole('checkbox', { name: /List the flagged items/ }).uncheck();
    await expect(preview(page)).not.toContainText('What ChangeRadar flagged');
    await expect(preview(page)).not.toContainText('QA test plan: login (');

    await page.getByRole('checkbox', { name: /Check AUTH-14 against the change/ }).check();
    await expect(preview(page)).toContainText('(new task) to check AUTH-14, assigned to Cassi Owens.');
    await expect(page.getByText('New task: Check AUTH-14 against the AUTH-12 change')).toBeVisible();
  });

  test('nothing to post disables approval', async ({ page }) => {
    await analyze(page);
    await page.getByRole('button', { name: 'Review and notify…' }).click();
    await page.getByLabel('Message to everyone').fill('');
    for (const box of await page.locator('.approval-people input[type=checkbox]').all()) await box.uncheck();
    await expect(page.getByText('Nothing yet')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve and post' })).toBeDisabled();
  });

  test('demo results can be reviewed but not posted', async ({ page }) => {
    await demo(page);
    await page.getByRole('button', { name: 'Review and notify…' }).click();
    await expect(preview(page)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Approve and post' })).toBeDisabled();
    await expect(page.getByText('Demo data: posting is off.')).toBeVisible();
  });

  const approve = async (page: Page, query: string) => {
    await analyze(page, query);
    await page.getByRole('button', { name: 'Review and notify…' }).click();
    await page.getByRole('checkbox', { name: /Check AUTH-14 against the change/ }).check();
    await page.getByRole('button', { name: 'Approve and post' }).click();
  };

  test('a successful post says what Jira did, including an unassigned task', async ({ page }) => {
    await approve(page, '');
    await expect(page.getByRole('heading', { name: 'Posted on AUTH-12' })).toBeVisible();
    await expect(page.getByText('Mentioned 7 people and created AUTH-16 (not assigned).')).toBeVisible();
  });

  test('a changed analysis is not posted; the fresh result replaces the old one', async ({ page }) => {
    await approve(page, 'post=stale');
    await expect(page.getByRole('status').filter({ hasText: 'Something changed since you reviewed the post' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Review and notify' })).toBeHidden();
  });

  test('a partial failure lists the task that was created', async ({ page }) => {
    await approve(page, 'post=partial');
    await expect(page.getByRole('alert')).toContainText('Created before it stopped: AUTH-16.');
  });

  test('a repeat is refused with a link to the earlier comment', async ({ page }) => {
    const calls = bridgeCalls(page);
    await approve(page, 'post=duplicate');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('already posted');
    await alert.getByRole('button', { name: 'Open the comment' }).click();
    await expect.poll(() => calls).toContain('router.open /browse/AUTH-12?focusedCommentId=10001');
  });

  test('a refused post shows the reason and keeps the review open', async ({ page }) => {
    await approve(page, 'post=error');
    await expect(page.getByRole('alert')).toContainText('you do not have permission to comment');
    await expect(page.getByRole('button', { name: 'Approve and post' })).toBeEnabled();
  });
});

test.describe('full-screen graph', () => {
  test('Expand opens the same result in the modal, with the selection', async ({ page }) => {
    await analyze(page);
    await node(page, 'AUTH-14').click();
    const [modal] = await Promise.all([page.waitForEvent('popup'), page.getByRole('button', { name: /Expand/ }).click()]);
    await expect(modal.locator('.radar-node')).toHaveCount(14);
    await expect(modal.getByRole('complementary', { name: 'Evidence' })).toContainText('Login acceptance tests');
  });
});

test.describe('layout and accessibility', () => {
  for (const width of [360, 480]) {
    test(`no sideways scrolling at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await analyze(page);
      await page.getByRole('button', { name: 'Review and notify…' }).click();
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    });
  }

  const axe = async (page: Page) => {
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes.length} (${v.help})`);
  };

  test('no serious accessibility problems: idle, result, list, review', async ({ page }) => {
    await page.goto('/');
    expect(await axe(page)).toEqual([]);
    await analyze(page);
    await node(page, 'AUTH-14').click();
    expect(await axe(page)).toEqual([]);
    await page.getByRole('tab', { name: 'List' }).click();
    expect(await axe(page)).toEqual([]);
    await page.getByRole('button', { name: 'Review and notify…' }).click();
    expect(await axe(page)).toEqual([]);
  });
});
