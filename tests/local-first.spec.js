const { test, expect } = require('@playwright/test');

// Local first (2026-12-09, end-user report of a slight delay on each step):
// the transit bar, the Chart Editor and the Ephemeris Report work their
// calculations out in the browser with the bundled engine (Swiss Ephemeris
// WASM, static/engine) instead of a server round trip per step. The engine's
// answers equal the server's (engine-parity specs); this checks the app
// really uses it, that the chart follows the slider mid-drag, and that the
// server still answers when the engine can't load.
// The rest of the suite runs with jq_engine_local = '0' (playwright.config.js);
// here it's cleared, so this is the default an end user gets.
test.use({ storageState: { cookies: [], origins: [] } });

const ATLAS = { Seattle: { lat: '47.6062', lon: '-122.3321', tz: -8, tzName: 'America/Los_Angeles' } };
const CHART = { id: 'c1', name: 'Test Person', date: '1982-11-02', time: '06:21:00', lat: '47.6062', lon: '-122.3321', tz: -8, locationName: 'Seattle' };

const STEP_API = /\/api\/v1\/(chart|chart\/transit|tz-offset)(\?|$)/;
const isStepReq = r => STEP_API.test(new URL(r.url()).pathname + new URL(r.url()).search.slice(0, 1));

async function boot(page) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript(({ atlas, chart }) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_atlas', JSON.stringify(atlas));
    localStorage.setItem('jyotish_charts', JSON.stringify([chart]));
  }, { atlas: ATLAS, chart: CHART });
  await page.goto('/');
  expect(await page.evaluate(() => localStorage.getItem('jq_engine_local'))).toBeNull();
  await page.evaluate(() => loadChart('c1'));
  await expect(page.locator('#chart text').first()).toBeVisible();
}

async function transitsAt(page, date, time) {
  await page.evaluate(() => setChartViewMode('transits'));
  await expect(page.locator('#transitBar')).toBeVisible();
  await page.evaluate(({ date, time }) => {
    document.getElementById('tDate').value = date;
    document.getElementById('tTime').value = time;
    transitRefetch();
  }, { date, time });
  await expect.poll(() => page.evaluate(() => transitData && transitData.birth_data.date)).toBe(date);
}

// Counts the step calculations that reach the server from here on.
function countServer(page) {
  const seen = [];
  page.on('request', r => { if (isStepReq(r)) seen.push(new URL(r.url()).pathname); });
  return seen;
}

test('transit steps are worked out in the browser, with the same answer as the server', async ({ page, request }) => {
  await boot(page);
  await transitsAt(page, '2026-01-31', '12:00:00');
  const server = countServer(page);

  await page.click('#trNextBtn');
  await expect(page.locator('#trMoment')).toHaveText('2026-02-01  12:00:00');
  await expect.poll(() => page.evaluate(() => transitData.birth_data.date)).toBe('2026-02-01');
  await page.click('#trUnitSw button[data-unit="month"]');
  await page.click('#trNextBtn');
  await expect.poll(() => page.evaluate(() => transitData.birth_data.date)).toBe('2026-03-01');
  await page.click('#trNowBtn');
  await expect.poll(() => page.evaluate(() => transitData.birth_data.date)).not.toBe('2026-03-01');
  expect(server).toEqual([]);

  // The browser's answer matches the server's for the same request.
  await page.evaluate(() => {
    document.getElementById('tDate').value = '2026-07-04';
    document.getElementById('tTime').value = '09:30:00';
    transitRefetch();
  });
  await expect.poll(() => page.evaluate(() => transitData.birth_data.date)).toBe('2026-07-04');
  const local = await page.evaluate(() => transitData);
  expect(local.birth_data.timezone_offset).toBe(-7);           // summer time, resolved locally
  const srv = await (await request.post('/api/v1/chart/transit', { data: local.birth_data })).json();
  for (const g of srv.grahas) {
    const l = local.grahas.find(x => x.graha === g.graha);
    expect(Math.abs(l.longitude - g.longitude), g.graha).toBeLessThan(1e-6);
  }
  expect(server).toEqual([]);
});

test('the chart follows the slider during a drag, not only on release', async ({ page }) => {
  await boot(page);
  await transitsAt(page, '2026-01-31', '12:00:00');
  await page.evaluate(() => {
    const s = document.getElementById('trSlider');
    s.value = '3';
    s.dispatchEvent(new Event('input', { bubbles: true }));   // finger still down
  });
  await expect.poll(() => page.evaluate(() => transitData.birth_data.date), { timeout: 1000 }).toBe('2026-02-03');
  await expect(page.locator('#trSlider')).toHaveValue('3');
});

test('Chart Editor steps are worked out in the browser', async ({ page }) => {
  await boot(page);
  await page.locator('#toolsBtn').click();
  await page.locator('#toolsMenu button:text-is("Edit Current Chart (Rectify)")').click();
  await expect(page.locator('#transitBar')).toHaveClass(/tr-editing/);
  await expect.poll(() => page.evaluate(() => lastData.birth_data.date)).toBe('1982-11-02');
  const server = countServer(page);
  await page.click('#trUnitSw button[data-unit="year"]');
  await page.click('#trNextBtn');
  await expect(page.locator('#trMoment')).toHaveText('1983-11-02  06:21:00');
  await expect.poll(() => page.evaluate(() => lastData.birth_data.date)).toBe('1983-11-02');
  expect(await page.evaluate(() => !!lastData.analysis)).toBe(true);
  expect(server).toEqual([]);
});

test('the engine is loaded as soon as a transit is on screen', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => setChartViewMode('transits'));
  await expect.poll(() => page.evaluate(() =>
    performance.getEntriesByType('resource').some(e => e.name.endsWith('swisseph.wasm')))).toBe(true);
});

test('when the engine cannot load, the server answers instead', async ({ page }) => {
  await page.route('**/static/engine/**', r => r.abort());
  await boot(page);
  await page.evaluate(() => setChartViewMode('transits'));
  await expect(page.locator('#transitBar')).toBeVisible();
  const req = page.waitForRequest(r => r.url().includes('/api/v1/chart/transit'));
  await page.click('#trNextBtn');
  await req;
  await expect(page.locator('#transitErrMsg')).toHaveText('');
});
