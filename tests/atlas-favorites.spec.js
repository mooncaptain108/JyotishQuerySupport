const { test, expect } = require('@playwright/test');

// Atlas favorites (2026-12-09): a Favorite checkbox, last column of Atlas >
// Locations, puts a location at the top of every location list (★ in the
// dropdowns). Any number can be marked. The Locations column headings stay
// in place while the list scrolls.

const ATLAS = {
  'Austin, USA':  { lat: '30.2672', lon: '-97.7431', tz: -6, tzName: 'America/Chicago' },
  'Berlin, Germany': { lat: '52.5200', lon: '13.4050', tz: 1, tzName: 'Europe/Berlin' },
  'Karachi, Pakistan': { lat: '24.8607', lon: '67.0011', tz: 5, tzName: 'Asia/Karachi' },
  'Zurich, Switzerland': { lat: '47.3769', lon: '8.5417', tz: 1, tzName: 'Europe/Zurich' },
};
const CHART = { id: 'c1', name: 'Test Person', date: '1982-11-02', time: '06:21:00', lat: '30.2672', lon: '-97.7431', tz: -6, locationName: 'Austin, USA' };

async function boot(page, atlas = ATLAS) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript(({ atlas, chart }) => {
    if (sessionStorage.getItem('booted')) return;
    sessionStorage.setItem('booted', '1');
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_atlas', JSON.stringify(atlas));
    localStorage.setItem('jyotish_charts', JSON.stringify([chart]));
  }, { atlas, chart: CHART });
  await page.goto('/');
}
async function openLocations(page) {
  await page.evaluate(() => openAtlasLocationsDialog());
  await expect(page.locator('#dlgAtlasLocations')).toBeVisible();
}
const listNames = page => page.locator('#atlasListWrap tbody tr').evaluateAll(rs => rs.map(r => r.dataset.name));
const favBox = (page, name) => page.locator(`#atlasListWrap tr[data-name="${name}"] td.fav-col input`);
const optionTexts = (page, sel) => page.locator(sel + ' option').evaluateAll(os => os.slice(1).map(o => o.textContent));
const atlas = page => page.evaluate(() => JSON.parse(localStorage.getItem('jyotish_atlas')));

test('Favorite is the last column; ticking moves the location to the top, unticking puts it back', async ({ page }) => {
  await boot(page);
  await openLocations(page);
  const heads = await page.locator('#atlasListWrap thead th').allTextContents();
  expect(heads[heads.length - 1]).toBe('Favorite');
  expect(await listNames(page)).toEqual(['Austin, USA', 'Berlin, Germany', 'Karachi, Pakistan', 'Zurich, Switzerland']);

  await favBox(page, 'Zurich, Switzerland').check();
  await favBox(page, 'Karachi, Pakistan').check();
  expect(await listNames(page)).toEqual(['Karachi, Pakistan', 'Zurich, Switzerland', 'Austin, USA', 'Berlin, Germany']);
  await expect(favBox(page, 'Karachi, Pakistan')).toBeChecked();
  const a = await atlas(page);
  expect([a['Karachi, Pakistan'].fav, a['Zurich, Switzerland'].fav, a['Austin, USA'].fav]).toEqual([true, true, undefined]);

  await favBox(page, 'Zurich, Switzerland').uncheck();
  expect(await listNames(page)).toEqual(['Karachi, Pakistan', 'Austin, USA', 'Berlin, Germany', 'Zurich, Switzerland']);
  expect((await atlas(page))['Zurich, Switzerland'].fav).toBeUndefined();
});

test('favorites come first, with a star, in the location dropdowns', async ({ page }) => {
  await boot(page, { ...ATLAS, 'Zurich, Switzerland': { ...ATLAS['Zurich, Switzerland'], fav: true } });
  const want = ['★ Zurich, Switzerland', 'Austin, USA', 'Berlin, Germany', 'Karachi, Pakistan'];
  await page.evaluate(() => openNewDialog());
  expect(await optionTexts(page, '#nAtlas')).toEqual(want);
  expect(await page.locator('#nAtlas option').nth(1).getAttribute('value')).toBe('Zurich, Switzerland');
  await page.evaluate(() => document.getElementById('dlgNew').close());
  await page.locator('#gearBtn').click();
  expect(await optionTexts(page, '#selPrashnaLoc')).toEqual(want);
  await page.evaluate(() => closeSettings());
  await page.evaluate(() => loadChart('c1'));
  await page.evaluate(() => setChartViewMode('transits'));
  await expect(page.locator('#transitBar')).toBeVisible();
  expect(await optionTexts(page, '#tAtlas')).toEqual(want);
  expect(await optionTexts(page, '#trLoc')).toEqual(want);
});

test('ticking a favorite with a transit on screen keeps the transit location', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => loadChart('c1'));
  await page.evaluate(() => setChartViewMode('transits'));
  await expect(page.locator('#trLoc')).toHaveValue('Austin, USA');
  await openLocations(page);
  await favBox(page, 'Berlin, Germany').check();
  await expect(page.locator('#tAtlas')).toHaveValue('Austin, USA');
  await expect(page.locator('#trLoc')).toHaveValue('Austin, USA');
  expect(await optionTexts(page, '#trLoc')).toEqual(['★ Berlin, Germany', 'Austin, USA', 'Karachi, Pakistan', 'Zurich, Switzerland']);
});

test('a favorite stays a favorite when renamed or merged', async ({ page }) => {
  await boot(page, { ...ATLAS, 'Karachi, Pakistan': { ...ATLAS['Karachi, Pakistan'], fav: true },
                     'Karachi': { lat: '24.8607', lon: '67.0011', tz: 5, tzName: 'Asia/Karachi', fav: true } });
  // Rename through Edit
  await page.evaluate(async () => {
    atlasEdit('Berlin, Germany');
    document.getElementById('aName').value = 'Berlin';
  });
  await page.evaluate(() => { const a = JSON.parse(localStorage.getItem('jyotish_atlas')); a['Berlin, Germany'].fav = true; localStorage.setItem('jyotish_atlas', JSON.stringify(a)); });
  await page.evaluate(() => atlasSave());
  await expect.poll(async () => (await atlas(page))['Berlin']).toBeTruthy();
  expect((await atlas(page))['Berlin'].fav).toBe(true);
  // Tidy up: merging a favorite into a plain duplicate keeps the mark
  await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('jyotish_atlas')); delete a['Karachi, Pakistan'].fav; localStorage.setItem('jyotish_atlas', JSON.stringify(a));
    atlasTidyMergeGroup('Karachi, Pakistan', ['Karachi, Pakistan', 'Karachi']);
  });
  const a = await atlas(page);
  expect(a['Karachi']).toBeUndefined();
  expect(a['Karachi, Pakistan'].fav).toBe(true);
});

test('the Locations headings stay in place while the list scrolls', async ({ page }) => {
  const many = { ...ATLAS };
  for (let i = 0; i < 60; i++) many[`Place ${String(i).padStart(2, '0')}, Testland`] = { lat: (10 + i / 10).toFixed(4), lon: '20.0000', tz: 1 };
  await page.setViewportSize({ width: 1000, height: 700 });
  await boot(page, many);
  await openLocations(page);
  const wrap = page.locator('#atlasListWrap');
  const top0 = (await page.locator('#atlasListWrap thead th').first().boundingBox()).y;
  await wrap.evaluate(w => { w.scrollTop = 600; });
  expect(await wrap.evaluate(w => w.scrollTop)).toBeGreaterThan(300);
  const top1 = (await page.locator('#atlasListWrap thead th').first().boundingBox()).y;
  expect(Math.abs(top1 - top0)).toBeLessThanOrEqual(1);
  // and it isn't see-through: the row under it is hidden behind it
  const bg = await page.locator('#atlasListWrap thead th').first().evaluate(th => getComputedStyle(th).backgroundColor);
  expect(bg).not.toBe('rgba(0, 0, 0, 0)');
});
