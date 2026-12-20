/**
 * Preview entry: renders the real panel, then optionally drives it for screenshots.
 *   auto=analyze|demo   click Analyze impact or Use demo data on load
 *   view=list           switch to the list view
 *   select=AUTH-14      open the evidence for the node whose label contains this text
 *   review=1            open the Review and notify step (add approve=1 to click Approve and post,
 *                       followup=AUTH-14 to tick that follow-up task first)
 *   showall=1           after selecting, click the graph's "Show the whole graph" control
 *   copy=1|blocked      click Copy report; blocked makes both clipboard paths fail, to show the manual fallback
 */
import '../src/main';

const params = new URLSearchParams(location.search);

function whenFound<T extends Element>(find: () => T | undefined | null, then: (el: T) => void, tries = 200) {
  const el = find();
  if (el) then(el);
  else if (tries > 0) setTimeout(() => whenFound(find, then, tries - 1), 50);
}

const button = (label: string) => () => [...document.querySelectorAll('button')].find((b) => b.textContent === label && !b.disabled);

const copy = params.get('copy');
if (copy === 'blocked') {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('blocked')) } });
  document.execCommand = () => false;
} else if (copy) {
  // Headless browsers have no clipboard: record what would have been copied.
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: async (text: string) => void (document.body.dataset.copied = String(text.length)) },
  });
}

const auto = params.get('auto');
if (auto) {
  whenFound(button(auto === 'demo' ? 'Use demo data' : 'Analyze impact'), (b) => {
    b.click();
    const view = params.get('view');
    const select = params.get('select');
    if (view === 'list') whenFound(button('List'), (t) => t.click());
    if (copy) whenFound(button('Copy report'), (c) => c.click());
    if (params.get('review')) {
      whenFound(button('Review and notify…'), (r) => {
        r.click();
        const followUp = params.get('followup');
        if (followUp)
          whenFound(
            () =>
              [...document.querySelectorAll<HTMLLabelElement>('.approval-tasks label')]
                .find((l) => l.textContent?.includes(`Check ${followUp}`))
                ?.querySelector('input'),
            (box) => box.click(),
          );
        if (params.get('approve')) setTimeout(() => whenFound(button('Approve and post'), (a) => a.click()), 200);
      });
    }
    if (select) {
      const target = () =>
        view === 'list'
          ? [...document.querySelectorAll<HTMLButtonElement>('.row-head')].find((r) => r.textContent?.includes(select))
          : [...document.querySelectorAll<HTMLElement>('.radar-node')].find((n) => n.getAttribute('aria-label')?.includes(select));
      setTimeout(
        () =>
          whenFound(target, (el) => {
            el.click();
            if (params.get('showall'))
              setTimeout(() => document.querySelector<HTMLButtonElement>('button[title="Show the whole graph"]')?.click(), 600);
          }),
        view === 'list' ? 100 : 0,
      );
    }
  });
}
