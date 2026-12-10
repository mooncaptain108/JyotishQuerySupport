const { test, expect } = require('@playwright/test');

// Prashna toolbar button (2026-12-09; was Charts > Prashna): a chart of this moment at Settings >
// Prashna Location. The time is "now" at that place, whatever zone the
// device is in; the chart is unsaved (Editor > Save as keeps it).

const ATLAS = {
  'Kolkata, India': { lat: '22.5726', lon: '88.3639', tz: 5.5, tzName: 'Asia/Kolkata' },
  'Seattle, USA':   { lat: '47.6062', lon: '-122.3321', tz: -8, tzName: 'America/Los_Angeles' },
};
const CHARTS = [{ id: 'c1', name: 'Test Person', date: '1982-01-15', time: '06:21:00', lat: '47.6062', lon: '-122.3321', tz: -8, locationName: 'Seattle, USA' }];

const isChartReq = r => /\/api\/v1\/chart$/.test(new URL(r.url()).pathname) && r.method() === 'POST';

async function boot(page, prashnaLoc) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript(({ atlas, charts, prashnaLoc }) => {
    if (sessionStorage.getItem('booted')) return;
    sessionStorage.setItem('booted', '1');
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_atlas', JSON.stringify(atlas));
    localStorage.setItem('jyotish_charts', JSON.stringify(charts));
    if (prashnaLoc) localStorage.setItem('jyotish_prashna_loc', prashnaLoc);
  }, { atlas: ATLAS, charts: CHARTS, prashnaLoc });
  await page.goto('/');
}

// Prashna is a toolbar button (was Charts > Prashna until 2026-12-10).
async function menuPrashna(page) {
  await page.locator('#prashnaBtn').click();
}

// "Now" at an IANA zone as YYYY-MM-DD and minutes since midnight.
function nowIn(zone) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()).map(p => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, min: Number(parts.hour) * 60 + Number(parts.minute) };
}

test('Settings lists saved locations for Prashna Location and remembers the choice', async ({ page }) => {
  await boot(page);
  await page.locator('#gearBtn').click();
  const sel = page.locator('#settingsPanel #selPrashnaLoc');
  await expect(sel).toBeVisible();
  await expect(sel).toHaveValue('');
  expect(await sel.locator('option').allTextContents()).toEqual(['— pick a saved location —', 'Kolkata, India', 'Seattle, USA']);
  await sel.selectOption('Kolkata, India');
  expect(await page.evaluate(() => localStorage.getItem('jyotish_prashna_loc'))).toBe('Kolkata, India');
  await page.evaluate(() => closeSettings());
  await page.locator('#gearBtn').click();
  await expect(sel).toHaveValue('Kolkata, India');
});

test.describe('device clock in another zone', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('Prashna button draws now at the Prashna Location, in its own time zone', async ({ page }) => {
    await boot(page, 'Kolkata, India');
    const req = page.waitForRequest(isChartReq);
    await menuPrashna(page);
    const body = JSON.parse((await req).postData());
    expect(body.latitude).toBeCloseTo(22.5726, 4);
    expect(body.longitude).toBeCloseTo(88.3639, 4);
    expect(body.timezone_offset).toBe(5.5);
    const want = nowIn('Asia/Kolkata');
    expect(body.date).toBe(want.date);
    const [h, m] = body.time.split(':').map(Number);
    expect(Math.abs(h * 60 + m - want.min) % 1440).toBeLessThanOrEqual(1);
    await expect(page.locator('#chart text.chart-ttl').first()).toContainText('Prashna · ' + want.date);
    await expect(page.locator('#chart text.chart-ttl').first()).toContainText('Kolkata, India');
    expect(await page.evaluate(() => [currentChartId, lastData.name])).toEqual([null, 'Prashna']);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('jyotish_charts')).length)).toBe(1); // nothing saved
  });
});

test('without a Prashna Location it says so and opens Settings', async ({ page }) => {
  await boot(page);
  let msg = '';
  page.on('dialog', d => { msg = d.message(); d.accept(); });
  let chartReqs = 0;
  page.on('request', r => { if (isChartReq(r)) chartReqs++; });
  await menuPrashna(page);
  await expect(page.locator('#settingsPanel')).toHaveClass(/open/);
  expect(msg).toContain('Choose a Prashna Location in Settings');
  expect(chartReqs).toBe(0);
});

test('a Prashna Location removed from the Atlas is reported', async ({ page }) => {
  await boot(page, 'Nowhere, XX');
  let msg = '';
  page.on('dialog', d => { msg = d.message(); d.accept(); });
  await menuPrashna(page);
  await expect(page.locator('#settingsPanel')).toHaveClass(/open/);
  expect(msg).toContain('"Nowhere, XX" is no longer in the Atlas');
  await expect(page.locator('#selPrashnaLoc')).toHaveValue('');
});

test('renaming the location in the Atlas keeps it as the Prashna Location', async ({ page }) => {
  await boot(page, 'Kolkata, India');
  await page.evaluate(() => repointAtlasName(['Kolkata, India'], 'Kolkata, West Bengal, India'));
  expect(await page.evaluate(() => localStorage.getItem('jyotish_prashna_loc'))).toBe('Kolkata, West Bengal, India');
});

test('the Prashna chart can be kept with Editor > Save as', async ({ page }) => {
  await boot(page, 'Seattle, USA');
  const req = page.waitForRequest(isChartReq);
  await menuPrashna(page);
  await req;
  await expect(page.locator('#chart text.chart-ttl').first()).toContainText('Prashna');
  page.on('dialog', d => d.accept('Prashna question 1'));
  await page.locator('#toolsBtn').click();
  await page.locator('#toolsMenu button:text-is("Edit Current Chart (Rectify)")').click();
  await expect(page.locator('#transitBar')).toHaveClass(/tr-editing/);
  await expect(page.locator('#trEditSave')).toBeHidden();               // unsaved chart: Save as only
  await page.locator('#trEditSaveAs').click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('jyotish_charts')).map(c => c.name)))
    .toContain('Prashna question 1');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('jyotish_charts')).find(c => c.name === 'Prashna question 1'));
  expect(saved.locationName).toBe('Seattle, USA');
});
