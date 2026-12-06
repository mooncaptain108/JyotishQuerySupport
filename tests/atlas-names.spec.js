const { test, expect } = require('@playwright/test');

// Atlas naming + duplicates (owner request 2026-12-06):
//  - Lookup replaces the typed name with the tidy English short name
//    ("Portland, OR, USA") and keeps the OSM id with the entry
//  - saving identical coordinates (4 dp) prompts Use existing / Save anyway /
//    Cancel; ANY coordinate difference saves silently as a separate location
//    (lagna/nakshatra sensitivity)
//  - a name used for different coordinates (any case) is refused
//  - Edit renames (old entry removed, charts + remembered forms follow)
//  - Tidy up duplicates merges exact-coordinate groups
// The geocoder is mocked: tests never call OpenStreetMap.

const PORTLAND = { place: 'Portland, Multnomah County, Oregon, United States', name: 'Portland, OR, USA', osm: 'relation/186579',
                   latitude: 45.520247, longitude: -122.674194, timezone: 'America/Los_Angeles', timezone_offset: -8 };

async function boot(page, { atlas = {}, charts = [], extra = {} } = {}) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.route('**/api/v1/geocode**', r => r.fulfill({ json: PORTLAND }));
  await page.addInitScript(({ atlas, charts, extra }) => {
    if (localStorage.getItem('jyotish_atlas')) return;   // seed once
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_atlas', JSON.stringify(atlas));
    localStorage.setItem('jyotish_charts', JSON.stringify(charts));
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, { atlas, charts, extra });
  await page.goto('/');
}

const atlasNow = page => page.evaluate(() => JSON.parse(localStorage.getItem('jyotish_atlas')));
const chartsNow = page => page.evaluate(() => JSON.parse(localStorage.getItem('jyotish_charts')));

async function newLocation(page, { name, lat, lon, lookup = false }) {
  await page.evaluate(() => openAtlasNewDialog());
  await page.fill('#aName', name);
  if (lookup) {
    await page.locator('#dlgAtlasNew button:text-is("Lookup")').click();
    await expect(page.locator('#aGeoStatus')).toContainText('Multnomah County');
  } else {
    await page.fill('#aLat', String(lat));
    await page.fill('#aLon', String(lon));
    await page.selectOption('#aTz', '-8');
  }
  await page.locator('#dlgAtlasNew button:text-is("Save Location")').click();
}
// Saving can wait on the duplicate prompt and a time-zone lookup.
const saved = (page, name) => expect(page.locator('#aGeoStatus')).toHaveText(`Saved "${name}".`);

test('Lookup replaces the typed name with the tidy name and keeps the OSM id', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => openAtlasNewDialog());
  await page.fill('#aName', 'portland,or');
  await page.locator('#dlgAtlasNew button:text-is("Lookup")').click();
  await expect(page.locator('#aName')).toHaveValue('Portland, OR, USA');
  await expect(page.locator('#aGeoStatus')).toHaveText('Portland, Multnomah County, Oregon, United States · America/Los_Angeles');
  await page.locator('#dlgAtlasNew button:text-is("Save Location")').click();
  await expect(page.locator('#aGeoStatus')).toHaveText('Saved "Portland, OR, USA".');
  expect(await atlasNow(page)).toEqual({ 'Portland, OR, USA':
    { lat: '45.5202', lon: '-122.6742', tz: -8, tzName: 'America/Los_Angeles', osm: 'relation/186579' } });
});

test('same place looked up again: prompt, Use existing adds nothing', async ({ page }) => {
  await boot(page);
  await newLocation(page, { name: 'portland,or', lookup: true });
  await newLocation(page, { name: 'Portland, Oregon', lookup: true });
  await expect(page.locator('#dlgAtlasDup')).toBeVisible();
  await expect(page.locator('#atlasDupMsg')).toContainText('Portland, OR, USA is already in your Atlas');
  await expect(page.locator('#atlasDupSave')).toBeHidden();     // same name: nothing to "save anyway"
  await page.locator('#atlasDupUse').click();
  await expect(page.locator('#aGeoStatus')).toHaveText('Using the saved "Portland, OR, USA".');
  expect(Object.keys(await atlasNow(page))).toEqual(['Portland, OR, USA']);
});

test('typed variant at identical coordinates: prompt names the existing entry; Save anyway keeps both', async ({ page }) => {
  await boot(page, { atlas: { 'Portland, OR, USA': { lat: '45.5202', lon: '-122.6742', tz: -8 } } });
  await newLocation(page, { name: 'portland,or', lat: 45.5202, lon: -122.6742 });
  await expect(page.locator('#atlasDupMsg')).toContainText('already saved as Portland, OR, USA');
  await page.locator('#atlasDupSave').click();
  await saved(page, 'portland,or');
  expect(Object.keys(await atlasNow(page)).sort()).toEqual(['Portland, OR, USA', 'portland,or']);
});

test('Cancel saves nothing', async ({ page }) => {
  await boot(page, { atlas: { 'Portland, OR, USA': { lat: '45.5202', lon: '-122.6742', tz: -8 } } });
  await newLocation(page, { name: 'PDX', lat: 45.5202, lon: -122.6742 });
  await page.locator('#atlasDupCancel').click();
  expect(Object.keys(await atlasNow(page))).toEqual(['Portland, OR, USA']);
  await expect(page.locator('#aName')).toHaveValue('PDX');      // form kept for a change
});

test('any coordinate difference saves silently as a separate location', async ({ page }) => {
  await boot(page, { atlas: { 'Portland, OR, USA': { lat: '45.5202', lon: '-122.6742', tz: -8 } } });
  await newLocation(page, { name: 'Portland hospital', lat: 45.5202, lon: -122.6743 });   // ~8 m east
  await saved(page, 'Portland hospital');
  await expect(page.locator('#dlgAtlasDup')).toBeHidden();
  await newLocation(page, { name: 'Portland north', lat: 45.5203, lon: -122.6742 });
  await saved(page, 'Portland north');
  await expect(page.locator('#dlgAtlasDup')).toBeHidden();
  expect(Object.keys(await atlasNow(page)).sort()).toEqual(['Portland hospital', 'Portland north', 'Portland, OR, USA']);
});

test('a name already used for different coordinates is refused, any capitalisation', async ({ page }) => {
  await boot(page, { atlas: { 'Portland, OR, USA': { lat: '45.5202', lon: '-122.6742', tz: -8 } } });
  let msg = '';
  page.on('dialog', d => { msg = d.message(); d.accept(); });
  await newLocation(page, { name: 'portland, or, usa', lat: 43.6591, lon: -70.2568 });
  await expect.poll(() => msg).toContain('is already in your Atlas at different coordinates');
  expect(Object.keys(await atlasNow(page))).toEqual(['Portland, OR, USA']);
});

test('Edit renames: old entry removed; charts and remembered forms follow', async ({ page }) => {
  await boot(page, {
    atlas: { 'portland,or': { lat: '45.5202', lon: '-122.6742', tz: -8 } },
    charts: [{ id: 'c1', name: 'A', date: '1990-01-01', time: '12:00:00', lat: '45.5202', lon: '-122.6742', tz: -8, locationName: 'portland,or' }],
    extra: { jyotish_new_form: JSON.stringify({ atlasName: 'portland,or' }), jyotish_muhurta_form: JSON.stringify({ atlas: 'portland,or', days: '30' }) },
  });
  await page.evaluate(() => atlasEdit('portland,or'));
  await page.locator('#dlgAtlasNew button:text-is("Lookup")').click();
  await expect(page.locator('#aName')).toHaveValue('Portland, OR, USA');
  await page.locator('#dlgAtlasNew button:text-is("Save Location")').click();
  await expect(page.locator('#dlgAtlasDup')).toBeHidden();      // its own old entry is not a duplicate
  expect(Object.keys(await atlasNow(page))).toEqual(['Portland, OR, USA']);
  expect((await chartsNow(page))[0].locationName).toBe('Portland, OR, USA');
  const forms = await page.evaluate(() => [JSON.parse(localStorage.getItem('jyotish_new_form')).atlasName,
                                           JSON.parse(localStorage.getItem('jyotish_muhurta_form'))]);
  expect(forms).toEqual(['Portland, OR, USA', { atlas: 'Portland, OR, USA', days: '30' }]);
});

test('Tidy up: groups exact-coordinate duplicates, keeps the most-used name, merges', async ({ page }) => {
  await boot(page, {
    atlas: {
      'portland,or':      { lat: '45.5202', lon: '-122.6742', tz: -8 },
      'Portland, OR':     { lat: '45.5202', lon: '-122.6742', tz: -8, tzName: 'America/Los_Angeles' },
      'Portland, Oregon': { lat: '45.5202', lon: '-122.6742', tz: -8 },
      'Portland hospital': { lat: '45.5202', lon: '-122.6743', tz: -8 },   // 4th decimal differs: separate
      'Kolkata':          { lat: '22.5726', lon: '88.3639', tz: 5.5 },
    },
    charts: [
      { id: 'c1', name: 'A', date: '1990-01-01', time: '12:00:00', lat: '45.5202', lon: '-122.6742', tz: -8, locationName: 'portland,or' },
      { id: 'c2', name: 'B', date: '1991-01-01', time: '12:00:00', lat: '45.5202', lon: '-122.6742', tz: -8, locationName: 'Portland, Oregon' },
      { id: 'c3', name: 'C', date: '1992-01-01', time: '12:00:00', lat: '45.5202', lon: '-122.6742', tz: -8, locationName: 'Portland, Oregon' },
    ],
  });
  await page.evaluate(() => openAtlasLocationsDialog());
  await page.locator('#dlgAtlasLocations button:text-is("Tidy up duplicates…")').click();
  const groups = page.locator('#atlasTidyWrap .tidy-group');
  await expect(groups).toHaveCount(1);
  await expect(groups.locator('label')).toHaveCount(3);
  await expect(groups.locator('input:checked')).toHaveValue('Portland, Oregon');   // 2 charts
  await groups.locator('input[value="Portland, OR"]').check();
  await groups.locator('button:text-is("Merge")').click();
  await expect(page.locator('#atlasTidyWrap')).toContainText('No duplicates');
  const atlas = await atlasNow(page);
  expect(Object.keys(atlas).sort()).toEqual(['Kolkata', 'Portland hospital', 'Portland, OR']);
  expect(atlas['Portland, OR'].tzName).toBe('America/Los_Angeles');
  expect((await chartsNow(page)).map(c => c.locationName)).toEqual(['Portland, OR', 'Portland, OR', 'Portland, OR']);
  // the charts' own coordinates are untouched
  expect((await chartsNow(page)).map(c => c.lon)).toEqual(['-122.6742', '-122.6742', '-122.6742']);
});

test('Tidy up with no duplicates says so; Merge all hidden', async ({ page }) => {
  await boot(page, { atlas: { 'Kolkata': { lat: '22.5726', lon: '88.3639', tz: 5.5 } } });
  await page.evaluate(() => openAtlasTidy());
  await expect(page.locator('#atlasTidyWrap')).toContainText('No duplicates');
  await expect(page.locator('#atlasTidyAllBtn')).toBeHidden();
});
