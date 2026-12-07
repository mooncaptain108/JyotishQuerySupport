const { test, expect, devices } = require('@playwright/test');

// Saved-location search above the location list, in New Chart and in the
// transit control bar (end-user request 2026-12-06: large Atlas). Matching is
// the Chart Library's: every typed word is a case-insensitive substring of
// the name. Search / Enter only. The list's first entry reports the count; a
// single match is picked (and loaded) straight away; Clear restores the list.

const ATLAS = {
  'Portland, Oregon, USA': { lat: '45.5152', lon: '-122.6784', tz: -8, tzName: 'America/Los_Angeles' },
  'Portland, Maine, USA':  { lat: '43.6591', lon: '-70.2568',  tz: -5, tzName: 'America/New_York' },
  'Porto, Portugal':       { lat: '41.1579', lon: '-8.6291',   tz: 0,  tzName: 'Europe/Lisbon' },
  'Karachi, Pakistan':     { lat: '24.8607', lon: '67.0011',   tz: 5,  tzName: 'Asia/Karachi' },
  'Kolkata, India':        { lat: '22.5726', lon: '88.3639',   tz: 5.5, tzName: 'Asia/Kolkata' },
};
const TOTAL = Object.keys(ATLAS).length;
const CHART = { id: 'c1', name: 'Test Person', date: '1982-11-02', time: '06:21:00', lat: '22.5726', lon: '88.3639', tz: 5.5, locationName: 'Kolkata, India' };

async function boot(page, extra = {}) {
  await page.route('**/static/Open.md**', route => route.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript(({ atlas, chart, extra }) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_atlas', JSON.stringify(atlas));
    localStorage.setItem('jyotish_charts', JSON.stringify([chart]));
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, { atlas: ATLAS, chart: CHART, extra });
  await page.goto('/');
}

// Lists sort by the part before the first comma only (the app's existing
// atlas sort), so the two Portlands keep Atlas order.
const options = (page, sel) => page.locator(`${sel} option`).allTextContents();

test.describe('New Chart', () => {
  test.beforeEach(async ({ page }) => {
    await boot(page);
    await page.evaluate(() => openNewDialog());
    await expect(page.locator('#dlgNew')).toBeVisible();
  });

  test('search field sits above the location list', async ({ page }) => {
    const boxY = (await page.locator('#nLocSearch').boundingBox()).y;
    const selY = (await page.locator('#nAtlas').boundingBox()).y;
    expect(boxY).toBeLessThan(selY);
  });

  test('narrows the list; every word must match; count in first entry', async ({ page }) => {
    await page.fill('#nLocSearch', 'port');
    await page.locator('#dlgNew button:text-is("Search")').click();
    expect(await options(page, '#nAtlas')).toEqual(['— 3 of 5 match —', 'Portland, Oregon, USA', 'Portland, Maine, USA', 'Porto, Portugal']);
    await expect(page.locator('#nLocSearchClear')).toBeVisible();

    await page.fill('#nLocSearch', 'PORT usa');
    await page.press('#nLocSearch', 'Enter');
    expect(await options(page, '#nAtlas')).toEqual(['— 2 of 5 match —', 'Portland, Oregon, USA', 'Portland, Maine, USA']);
  });

  test('no matches says so', async ({ page }) => {
    await page.fill('#nLocSearch', 'zzz');
    await page.press('#nLocSearch', 'Enter');
    expect(await options(page, '#nAtlas')).toEqual([`— no matches (of ${TOTAL}) —`]);
  });

  test('a single match is picked and fills lat/lon', async ({ page }) => {
    await page.fill('#nLocSearch', 'karach');
    await page.press('#nLocSearch', 'Enter');
    await expect(page.locator('#nAtlas')).toHaveValue('Karachi, Pakistan');
    await expect(page.locator('#nLat')).toHaveValue('24.8607');
    await expect(page.locator('#nLon')).toHaveValue('67.0011');
  });

  test('Clear restores the full list and keeps the selection', async ({ page }) => {
    await page.fill('#nLocSearch', 'kolkata');
    await page.press('#nLocSearch', 'Enter');
    await expect(page.locator('#nAtlas')).toHaveValue('Kolkata, India');
    await page.locator('#nLocSearchClear').click();
    expect(await options(page, '#nAtlas')).toHaveLength(TOTAL + 1);
    await expect(page.locator('#nAtlas')).toHaveValue('Kolkata, India');
    await expect(page.locator('#nLocSearch')).toHaveValue('');
    await expect(page.locator('#nLocSearchClear')).toBeHidden();
  });

  test('reopening the dialog starts with no search', async ({ page }) => {
    await page.fill('#nLocSearch', 'port');
    await page.press('#nLocSearch', 'Enter');
    await page.evaluate(() => { document.getElementById('dlgNew').close(); openNewDialog(); });
    await expect(page.locator('#nLocSearch')).toHaveValue('');
    expect(await options(page, '#nAtlas')).toHaveLength(TOTAL + 1);
  });
});

async function transitView(page, extra) {
  await boot(page, extra);
  const transit = page.waitForResponse(r => r.url().includes('/api/v1/chart/transit'));
  await page.evaluate(() => loadChart('c1'));
  await transit;
  await page.evaluate(() => setChartViewMode('transits'));
  await expect(page.locator('#transitBar')).toBeVisible();
}

// Waits for the transit response to one specific request (by its body), so a
// slower response to an earlier request can't satisfy the wait -- that race
// made this test flake about one full-suite run in three.
const transitDone = (page, pred) => page.waitForResponse(r => {
  if (!r.url().includes('/api/v1/chart/transit')) return false;
  try { return pred(JSON.parse(r.request().postData() || '{}')); } catch { return false; }
});
const atLat = lat => b => Math.abs(b.latitude - lat) < 0.001;

test.describe('transit bar', () => {
  test('search above the list; single match moves the transit there; filter survives a step', async ({ page }) => {
    await transitView(page);
    const boxY = (await page.locator('#trLocSearch').boundingBox()).y;
    const selY = (await page.locator('#trLoc').boundingBox()).y;
    expect(boxY).toBeLessThan(selY);

    await page.fill('#trLocSearch', 'port');
    await page.press('#trLocSearch', 'Enter');
    expect(await options(page, '#trLoc')).toEqual(['— 3 of 5 match —', 'Portland, Oregon, USA', 'Portland, Maine, USA', 'Porto, Portugal']);
    // Current place (Kolkata) isn't in the matches: list shows the count line;
    // the transit itself is unchanged.
    await expect(page.locator('#trLoc')).toHaveValue('');
    await expect(page.locator('#tAtlas')).toHaveValue('Kolkata, India');

    // Pick one from the narrowed list: transit re-fetched for that place.
    let done = transitDone(page, atLat(41.1579));
    await page.selectOption('#trLoc', 'Porto, Portugal');
    await done;
    await expect(page.locator('#tAtlas')).toHaveValue('Porto, Portugal');

    // A step re-syncs the bar; the narrowed list must survive it.
    const before = await page.locator('#trDate').inputValue();
    done = transitDone(page, b => atLat(41.1579)(b) && b.date !== before);
    await page.locator('#trNextBtn').click();
    await done;
    expect(await options(page, '#trLoc')).toHaveLength(4);
    await expect(page.locator('#trLoc')).toHaveValue('Porto, Portugal');

    // Single match: picked and loaded at once.
    done = transitDone(page, atLat(24.8607));
    await page.fill('#trLocSearch', 'karachi');
    await page.locator('#transitBar button:text-is("Search")').click();
    await done;
    await expect(page.locator('#trLoc')).toHaveValue('Karachi, Pakistan');

    await page.locator('#trLocSearchClear').click();
    expect(await options(page, '#trLoc')).toHaveLength(TOTAL + 1);
    await expect(page.locator('#trLoc')).toHaveValue('Karachi, Pakistan');
  });
});

test.describe('phone, controls under Dasha, compressed view', () => {
  const { defaultBrowserType, ...pixel } = devices['Pixel 7'];
  test.use({ ...pixel, viewport: { width: 915, height: 412 } });

  test('field and both buttons stay on one row inside the bar', async ({ page }) => {
    await transitView(page, { jyotish_transit_bar_pos: 'dasha', jyotish_tw_tr_dt_compact: '1' });
    await page.fill('#trLocSearch', 'port');
    await page.press('#trLocSearch', 'Enter');
    await expect(page.locator('#trLocSearchClear')).toBeVisible();
    const r = await page.evaluate(() => {
      const b = id => document.getElementById(id).getBoundingClientRect();
      const box = b('trLocSearch'), clr = b('trLocSearchClear'), bar = b('transitBar'), loc = b('trLoc');
      const search = document.querySelector('#transitBar .tr-ls button').getBoundingClientRect();
      return { oneRow: Math.abs(box.top - search.top) < 4 && Math.abs(box.top - clr.top) < 4,
               within: box.left >= bar.left - 0.5 && clr.right <= bar.right + 0.5,
               above: box.bottom <= loc.top + 0.5, boxW: box.width };
    });
    expect(r.oneRow).toBe(true);
    expect(r.within).toBe(true);
    expect(r.above).toBe(true);
    expect(r.boxW).toBeGreaterThan(40);
    if (process.env.LOC_SHOTS) await page.screenshot({ path: `${process.env.LOC_SHOTS}/loc-phone.png` });
  });
});
