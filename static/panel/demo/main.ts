/**
 * Web demo entry: renders the real panel. Inside the demo page's iframe it reports its height, so
 * the page can grow the iframe the way Jira grows an issue panel, and with ?auto clicks Analyze
 * impact once (after a scenario switch or an edited change).
 */
import '../src/main';

type DemoHost = { changeRadarDemo?: { resize(h: number): void } };
const params = new URLSearchParams(location.search);

if (window.parent !== window && !params.has('modal')) {
  const report = () => (window.parent as unknown as DemoHost).changeRadarDemo?.resize(Math.ceil(document.body.getBoundingClientRect().height));
  new ResizeObserver(report).observe(document.body);
  report();
}

if (params.has('auto')) {
  const click = (tries: number) => {
    const b = [...document.querySelectorAll('button')].find((x) => x.textContent === 'Analyze impact' && !x.disabled);
    if (b) b.click();
    else if (tries > 0) setTimeout(() => click(tries - 1), 50);
  };
  click(200);
}
