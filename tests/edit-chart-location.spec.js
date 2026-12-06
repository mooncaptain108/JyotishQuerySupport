const { test, expect } = require('@playwright/test');

// Edit Chart: a chart whose locationName has no atlas entry (atlas entry
// deleted, or charts imported before Import built the atlas, d3200fd) used to
// open with a blank Pick Location, and Submit then saved locationName ''.
// editChart() now re-creates the atlas entry from the chart's own lat/lon/tz
// (same helper as Import: tz-lookup, reuse an entry only at identical
// coordinates) and
// selects it.

const ATLAS = { Home: { lat: '47.0000', lon: '-122.0000', tz: -8 } };
const CHARTS = [
  { id: 'c1', name: 'Orphan Kolkata', date: '1980-03-01', time: '10:00:00', lat: '22.5726', lon: '88.3639', tz: 5.5, locationName: 'Kolkata, India' },
  { id: 'c2', name: 'Near Home',      date: '1990-01-01', time: '12:00:00', lat: '47.0050', lon: '-122.0050', tz: -8, locationName: 'Old Home Name' },
  { id: 'c3', name: 'No Place',       date: '1995-05-05', time: '08:00:00', lat: '28.6000', lon: '77.2000', tz: 5.5 },
];

test.beforeEach(async ({ page }) => {
  await page.route('**/static/Open.md**', route =>
    route.fulfill({ body: '# Jyotish Query\n\nWelcome.' })
  );
  page.on('dialog', dialog => dialog.accept());
  await page.addInitScript(({ atlas, charts }) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    if (!localStorage.getItem('jyotish_charts')) {
      localStorage.setItem('jyotish_atlas', JSON.stringify(atlas));
      localStorage.setItem('jyotish_charts', JSON.stringify(charts));
    }
  }, { atlas: ATLAS, charts: CHARTS });
  await page.goto('/');
});

async function editByName(page, name) {
  await page.locator('#chartsBtn').click();
  await page.locator('#chartsMenu button:has-text("Charts")').click();
  await expect(page.locator('#dlgOpen')).toBeVisible();
  await page.locator('#chartListWrap tr.data-row', { hasText: name }).locator('button:text-is("Edit")').click();
  await expect(page.locator('#dlgNew')).toBeVisible();
}

const store = (page, key) => page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);

test('orphaned location name is restored to the atlas and selected', async ({ page }) => {
  await editByName(page, 'Orphan Kolkata');
  await expect(page.locator('#nAtlas')).toHaveValue('Kolkata, India');
  const atlas = await store(page, 'jyotish_atlas');
  expect(atlas['Kolkata, India']).toMatchObject({ lat: '22.5726', lon: '88.3639', tz: 5.5 });
  expect(atlas['Kolkata, India'].tzName).toBe('Asia/Kolkata');
  await expect(page.locator('#nTz')).toHaveValue('5.5');
});

test('orphan near (but not at) an existing entry gets its own entry, not the neighbour', async ({ page }) => {
  await editByName(page, 'Near Home');
  await expect(page.locator('#nAtlas')).toHaveValue('Old Home Name');
  const atlas = await store(page, 'jyotish_atlas');
  expect(Object.keys(atlas).sort()).toEqual(['Home', 'Old Home Name']);
  expect(atlas['Old Home Name']).toMatchObject({ lat: '47.0050', lon: '-122.0050' });
});

test('orphan at identical coordinates to an existing entry reuses that entry', async ({ page }) => {
  await page.evaluate(() => {
    const cs = JSON.parse(localStorage.getItem('jyotish_charts'));
    Object.assign(cs.find(c => c.id === 'c2'), { lat: '47.0000', lon: '-122.0000' });
    localStorage.setItem('jyotish_charts', JSON.stringify(cs));
  });
  await editByName(page, 'Near Home');
  await expect(page.locator('#nAtlas')).toHaveValue('Home');
  const atlas = await store(page, 'jyotish_atlas');
  expect(Object.keys(atlas)).toEqual(['Home']);
  const charts = await store(page, 'jyotish_charts');
  expect(charts.find(c => c.id === 'c2').locationName).toBe('Home');
});

test('chart with no location name stays blank and adds nothing', async ({ page }) => {
  await editByName(page, 'No Place');
  await page.waitForTimeout(500);
  await expect(page.locator('#nAtlas')).toHaveValue('');
  expect(Object.keys(await store(page, 'jyotish_atlas'))).toEqual(['Home']);
});

test('Submit after repair keeps the location name', async ({ page }) => {
  await editByName(page, 'Orphan Kolkata');
  await expect(page.locator('#nAtlas')).toHaveValue('Kolkata, India');
  await page.locator('#dlgNew button:text-is("Submit")').click();
  // Submit leaves the dialog open; wait for the re-saved record (it gains dst).
  await expect.poll(async () => (await store(page, 'jyotish_charts')).find(c => c.id === 'c1'))
    .toMatchObject({ dst: expect.any(Boolean), locationName: 'Kolkata, India' });
});

test('Submit keeps the old name even if the atlas entry is still missing', async ({ page }) => {
  // Simulate a repair that didn't take: remove the re-created entry so the
  // select is blank at Submit time, coordinates unchanged.
  await editByName(page, 'Orphan Kolkata');
  await expect(page.locator('#nAtlas')).toHaveValue('Kolkata, India');
  await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('jyotish_atlas'));
    delete a['Kolkata, India'];
    localStorage.setItem('jyotish_atlas', JSON.stringify(a));
    rebuildNewAtlasSelect();
  });
  await expect(page.locator('#nAtlas')).toHaveValue('');
  await page.locator('#dlgNew button:text-is("Submit")').click();
  // Submit leaves the dialog open; wait for the re-saved record (it gains dst).
  await expect.poll(async () => (await store(page, 'jyotish_charts')).find(c => c.id === 'c1'))
    .toMatchObject({ dst: expect.any(Boolean), locationName: 'Kolkata, India' });
});
