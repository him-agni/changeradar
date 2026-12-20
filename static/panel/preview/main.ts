/**
 * Preview entry: renders the real panel, then optionally drives it for screenshots.
 *   auto=analyze|demo   click Analyze impact or Use demo data on load
 *   view=list           switch to the list view
 *   select=AUTH-14      open the evidence for the node whose label contains this text
 *   review=1            open the Review and notify step (add approve=1 to click Approve and post)
 *   showall=1           after selecting, click the graph's "Show the whole graph" control
 */
import '../src/main';

const params = new URLSearchParams(location.search);

function whenFound<T extends Element>(find: () => T | undefined | null, then: (el: T) => void, tries = 200) {
  const el = find();
  if (el) then(el);
  else if (tries > 0) setTimeout(() => whenFound(find, then, tries - 1), 50);
}

const button = (label: string) => () => [...document.querySelectorAll('button')].find((b) => b.textContent === label && !b.disabled);

const auto = params.get('auto');
if (auto) {
  whenFound(button(auto === 'demo' ? 'Use demo data' : 'Analyze impact'), (b) => {
    b.click();
    const view = params.get('view');
    const select = params.get('select');
    if (view === 'list') whenFound(button('List'), (t) => t.click());
    if (params.get('review')) {
      whenFound(button('Review and notify…'), (r) => {
        r.click();
        if (params.get('approve')) whenFound(button('Approve and post'), (a) => a.click());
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
