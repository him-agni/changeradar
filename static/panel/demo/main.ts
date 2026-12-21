/**
 * Web demo entry: renders the real panel and, inside the demo page's iframe, reports its height so
 * the page can grow the iframe the way Jira grows an issue panel.
 */
import '../src/main';

type DemoHost = { changeRadarDemo?: { resize(h: number): void } };

if (window.parent !== window && !new URLSearchParams(location.search).has('modal')) {
  const report = () => (window.parent as unknown as DemoHost).changeRadarDemo?.resize(Math.ceil(document.body.getBoundingClientRect().height));
  new ResizeObserver(report).observe(document.body);
  report();
}
