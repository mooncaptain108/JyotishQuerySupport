const { test, expect } = require('@playwright/test');

// Atlas > Locations search (2026-12-06): Chart Library pattern -- narrows the
// list on Search / Enter, every word must appear in "name lat lon" (case
// ignored); count line + Clear; the search survives Edit / Delete / Tidy up
// rebuilds and is reset when the dialog is reopened.
// Also: names with an apostrophe used to break their Edit/Del buttons.

const ATLAS = {
  'Portland, OR, USA':     { lat: '45.5202', lon: '-122.6742', tz: -8 },
  'Portland, ME, USA':     { lat: '43.6591', lon: '-70.2568', tz: -5 },
  'Porto, Portugal':       { lat: '41.1579', lon: '-8.6291', tz: 0 },
  "Coeur d'Alene, ID, USA": { lat: '47.6777', lon: '-116.7805', tz: -8 },
  'Kolkata, West Bengal, India': { lat: '22.5726', lon: '88.3639', tz: 5.5 },
};
const TOTAL = Object.keys(ATLAS).length;

test.beforeEach(async ({ page }) => {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript((atlas) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    if (!localStorage.getItem('jyotish_atlas')) localStorage.setItem('jyotish_atlas', JSON.stringify(atlas));
  }, ATLAS);
  await page.goto('/');
  await page.locator('#atlasBtn, button:has-text("Atlas")').first().click();
  await page.locator('#atlasMenu button:text-is("Locations")').click();
  await expect(page.locator('#dlgAtlasLocations')).toBeVisible();
});

const rows = page => page.locator('#atlasListWrap tbody tr');
const names = async page => (await rows(page).locator('td:first-child').allTextContents()).sort();

test('opens unfiltered: all locations, no count line, no Clear', async ({ page }) => {
  await expect(rows(page)).toHaveCount(TOTAL);
  await expect(page.locator('#atlasSearchStatus')).toBeHidden();
  await expect(page.locator('#atlasSearchClearBtn')).toBeHidden();
});

test('does not filter while typing; Search narrows by every word', async ({ page }) => {
  await page.fill('#atlasSearchBox', 'port usa');
  await expect(rows(page)).toHaveCount(TOTAL);
  await page.locator('#dlgAtlasLocations button:text-is("Search")').click();
  expect(await names(page)).toEqual(['Portland, ME, USA', 'Portland, OR, USA']);
  await expect(page.locator('#atlasSearchStatus')).toHaveText(`2 of ${TOTAL} locations match.`);
});

test('Enter searches; coordinates match too', async ({ page }) => {
  await page.fill('#atlasSearchBox', '45.52');
  await page.press('#atlasSearchBox', 'Enter');
  expect(await names(page)).toEqual(['Portland, OR, USA']);
  await page.fill('#atlasSearchBox', '-8.6291');
  await page.press('#atlasSearchBox', 'Enter');
  expect(await names(page)).toEqual(['Porto, Portugal']);
});

test('no matches says so; Clear restores everything', async ({ page }) => {
  await page.fill('#atlasSearchBox', 'zzz');
  await page.press('#atlasSearchBox', 'Enter');
  await expect(page.locator('#atlasListWrap')).toContainText('No locations match that search.');
  await expect(page.locator('#atlasSearchStatus')).toHaveText(`0 of ${TOTAL} locations match.`);
  await page.locator('#atlasSearchClearBtn').click();
  await expect(rows(page)).toHaveCount(TOTAL);
  await expect(page.locator('#atlasSearchBox')).toHaveValue('');
  await expect(page.locator('#atlasSearchStatus')).toBeHidden();
});

test('search survives a Delete from the results; reopening the dialog resets it', async ({ page }) => {
  page.on('dialog', d => d.accept());
  await page.fill('#atlasSearchBox', 'portland');
  await page.press('#atlasSearchBox', 'Enter');
  await rows(page).filter({ hasText: 'Portland, ME, USA' }).locator('button:text-is("Del")').click();
  expect(await names(page)).toEqual(['Portland, OR, USA']);
  await expect(page.locator('#atlasSearchStatus')).toHaveText(`1 of ${TOTAL - 1} locations match.`);
  await page.evaluate(() => { document.getElementById('dlgAtlasLocations').close(); openAtlasLocationsDialog(); });
  await expect(page.locator('#atlasSearchBox')).toHaveValue('');
  await expect(rows(page)).toHaveCount(TOTAL - 1);
});

test("a name with an apostrophe: Edit and Del work", async ({ page }) => {
  await page.fill('#atlasSearchBox', "coeur");
  await page.press('#atlasSearchBox', 'Enter');
  await rows(page).first().locator('button:text-is("Edit")').click();
  await expect(page.locator('#dlgAtlasNew')).toBeVisible();
  await expect(page.locator('#aName')).toHaveValue("Coeur d'Alene, ID, USA");
  await expect(page.locator('#aLat')).toHaveValue('47.6777');
  await page.evaluate(() => document.getElementById('dlgAtlasNew').close());
  let asked = '';
  page.on('dialog', d => { asked = d.message(); d.accept(); });
  await rows(page).first().locator('button:text-is("Del")').click();
  await expect.poll(() => asked).toBe(`Delete "Coeur d'Alene, ID, USA"?`);
  await expect(page.locator('#atlasListWrap')).toContainText('No locations match that search.');
  expect(Object.keys(await page.evaluate(() => JSON.parse(localStorage.getItem('jyotish_atlas'))))).not.toContain("Coeur d'Alene, ID, USA");
});
