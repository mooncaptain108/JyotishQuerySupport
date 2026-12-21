const { test, expect } = require('@playwright/test');

// Names-only divisional charts (D9 etc.) stack planets two per row. Symbols
// are taller than letters, so at the letters' row height (14) the Sun ran into
// Ketu below it (end-user report 2026-12-21: Multan, 16 Dec 2026, D9 house 1).
// Rows are 22 apart with Planet glyphs on; letters keep 14.

const CHART = { id: 'c1', name: 'T', date: '2026-12-16', time: '09:36:53', lat: '30.1978', lon: '71.4720', tz: 5, locationName: 'Multan' };

async function boot(page, extra = {}) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# x' }));
  await page.addInitScript(({ c, extra }) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_atlas', JSON.stringify({ Multan: { lat: c.lat, lon: c.lon, tz: 5 } }));
    localStorage.setItem('jyotish_charts', JSON.stringify([c]));
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, { c: CHART, extra });
  await page.goto('/');
  await page.evaluate(() => loadChart('c1'));
  await expect(page.locator('#d9Chart .pn, #d9Chart use.gp').first()).toBeAttached();
}

// Gap in chart units between the drawn edges (line width included) of the
// closest two symbols that sit one above the other.
const minGap = page => page.evaluate(() => {
  const ink = [...document.querySelectorAll('#d9Chart use.gp')].map(u => {
    const b = u.getBBox(), k = +u.getAttribute('width') / 24;
    const sym = document.querySelector(u.getAttribute('href'));
    const sw = Math.max(...[...sym.children].map(e => {
      const m = /var\((--[\w-]+)/.exec(e.getAttribute('style') || '');
      const v = m && getComputedStyle(u).getPropertyValue(m[1]).trim();
      const d = /,\s*([\d.]+)/.exec(e.getAttribute('style') || '');
      return parseFloat(v || (d && d[1]) || 0);
    })) * k / 2;
    return { x: +u.getAttribute('x'), top: b.y - sw, bottom: b.y + b.height + sw };
  });
  let g = Infinity;
  for (const a of ink) for (const b of ink)
    if (a !== b && Math.abs(a.x - b.x) < 1 && b.top > a.top && b.top - a.top < 40) g = Math.min(g, b.top - a.bottom);
  return g;
});

for (const [name, extra] of [['normal', {}], ['bold', { jyotish_tw_pg_bold: '1' }]]) {
  for (const [w, h] of [[1920, 1080], [980, 425]]) {
    test(`Sun and Ketu symbols do not touch: ${name}, ${w}x${h}`, async ({ page }) => {
      await page.setViewportSize({ width: w, height: h });
      await boot(page, { jyotish_planet_glyphs: '1', ...extra });
      const g = await minGap(page);
      expect(g).toBeGreaterThan(2);
      expect(g).toBeLessThan(10);
    });
  }
}

test('letters keep their row height', async ({ page }) => {
  await boot(page);
  const y = await page.locator('#d9Chart text.pn').evaluateAll(ts =>
    Object.fromEntries(ts.map(t => [t.textContent, +t.getAttribute('y')])));
  expect(y.Ke - y.Su).toBe(14);
});

test('crowded houses: symbols stay clear of each other and inside the chart', async ({ page }) => {
  await boot(page, { jyotish_planet_glyphs: '1', jyotish_tw_pg_bold: '1' });
  for (const [a, b] of [[0, 1], [3, 2], [6, 7], [9, 11]]) {
    await page.evaluate(([a, b]) => {
      const d = JSON.parse(JSON.stringify(lastData));
      const c = d.divisional_charts.find(c => c.chart_type === 'D9');
      c.grahas.forEach((g, i) => { g.rashi = (c.lagna.rashi - 1 + (i < 5 ? a : b)) % 12 + 1; });
      renderD9Chart(d, lastAnalysis);
    }, [a, b]);
    expect(await minGap(page)).toBeGreaterThan(1);
    if (process.env.SHOT) await page.locator('#d9Chart').screenshot({ path: `${process.env.SHOT}/crowd-${a}.png`, scale: 'css' });
  }
});
