const { test, expect } = require('@playwright/test');

// The divisional chart dropdown (#divChartSelect) sits in #d9Label, a strip
// over the D9 SVG's top margin sized min(4.58vw,4.58vh). On short screens (a
// phone held sideways: the page is laid out 980 px wide, so ~425 px tall on a
// 19.5:9 phone) the fixed 1rem / 31 px dropdown spilled over the top of the
// D9 chart (end-user report 2026-12-13). It now shrinks with the strip; on
// big screens it is the same size as before.

async function boot(page) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# x' }));
  await page.addInitScript(() => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_tests_visible', '0');
    localStorage.setItem('jyotish_atlas', JSON.stringify({ Home: { lat: '47.6', lon: '-122.3', tz: -8 } }));
    localStorage.setItem('jyotish_charts', JSON.stringify([{ id: 'c1', name: 'Test Person', date: '1982-11-02', time: '14:30:00', lat: '47.6', lon: '-122.3', tz: -8, locationName: 'Home' }]));
  });
  await page.goto('/');
  await page.evaluate(() => loadChart('c1'));
  await expect(page.locator('#d9Chart polygon').first()).toBeAttached();
}
const fit = page => page.evaluate(() => {
  const sel = document.getElementById('divChartSelect').getBoundingClientRect();
  const lab = document.getElementById('d9Label').getBoundingClientRect();
  const top = Math.min(...[...document.querySelectorAll('#d9Chart polygon, #d9Chart line')].map(e => e.getBoundingClientRect().top));
  return { selTop: sel.top, selBottom: sel.bottom, selH: sel.height, labTop: lab.top, chartTop: top,
           font: parseFloat(getComputedStyle(document.getElementById('divChartSelect')).fontSize) };
});

for (const [w, h, label] of [[980, 425, 'A15 sideways'], [980, 552, 'iPhone SE sideways'], [1280, 752, 'tablet sideways'], [1920, 1080, 'desktop']]) {
  test(`dropdown stays clear of the D9 chart: ${label} (${w}x${h})`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await boot(page);
    const f = await fit(page);
    expect(f.selBottom).toBeLessThanOrEqual(f.chartTop + 0.5);
    expect(f.selTop).toBeGreaterThanOrEqual(f.labTop - 0.5);
  });
}

test('big screens unchanged: full 1rem text, full height', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await boot(page);
  const f = await fit(page);
  expect(f.font).toBe(16);
  expect(Math.round(f.selH)).toBeGreaterThanOrEqual(30);
});
