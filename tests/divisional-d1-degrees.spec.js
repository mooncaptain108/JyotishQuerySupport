const { test, expect } = require('@playwright/test');

// Divisional Chart panel, D1 (2026-12-09): planets with their degrees, drawn
// like the panel's Transit entry (one per line, sorted by degree in each
// house, natal-analysis colours). The other D-charts stay names-only.

const ATLAS = { Seattle: { lat: '47.6062', lon: '-122.3321', tz: -8, tzName: 'America/Los_Angeles' } };
const CHART = { id: 'c1', name: 'Test Person', date: '1982-11-02', time: '06:21:00', lat: '47.6062', lon: '-122.3321', tz: -8, locationName: 'Seattle' };

async function boot(page) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript(({ atlas, chart }) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_atlas', JSON.stringify(atlas));
    localStorage.setItem('jyotish_charts', JSON.stringify([chart]));
  }, { atlas: ATLAS, chart: CHART });
  await page.goto('/');
  await page.evaluate(() => loadChart('c1'));
  await expect(page.locator('#chart text.pl').first()).toBeVisible();
}
const pick = (page, v) => page.evaluate(v => { const s = document.getElementById('divChartSelect'); s.value = v; s.dispatchEvent(new Event('change')); }, v);
const labels = (page, svg) => page.locator(`#${svg} text.pl`).evaluateAll(ts => ts.map(t => t.textContent.trim()).sort());

test('D1 in the divisional panel shows each planet with its degrees, as the main chart does', async ({ page }) => {
  await boot(page);
  await pick(page, 'D1');
  const d1 = await labels(page, 'd9Chart');
  expect(d1.length).toBe(10);                               // As + 9 planets
  for (const l of d1) expect(l).toMatch(/\d+:\d\d$/);
  expect(d1).toEqual(await labels(page, 'chart'));
});

test('D9 stays names only', async ({ page }) => {
  await boot(page);
  await pick(page, 'D9');
  for (const l of await labels(page, 'd9Chart')) expect(l).not.toMatch(/\d/);
});

test('D1 degrees follow the decimal-degrees setting', async ({ page }) => {
  await boot(page);
  await pick(page, 'D1');
  await page.evaluate(() => { localStorage.setItem('jyotish_deg_fmt', 'decimal'); renderD9Chart(lastData, lastAnalysis); });
  for (const l of await labels(page, 'd9Chart')) expect(l).toMatch(/\d+\.\d\d$/);
});
