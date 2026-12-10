const { test, expect } = require('@playwright/test');

// Chart Editor (2026-12-07): Tools > Edit Current Chart (Rectify) (was Charts > Editor) edits the chart on screen in
// place (Chart view only) -- the transit bar drives the chart's own
// date/time/place, everything follows live; Save / Save as / Close.
// Tools > Muhurta Build (Manual): start form (time = now, user picks the place),
// then the editor; Save as only, name prefilled "Muhurta ".

const ATLAS = {
  'Seattle, WA, USA': { lat: '47.6062', lon: '-122.3321', tz: -8, tzName: 'America/Los_Angeles' },
  'Kolkata, West Bengal, India': { lat: '22.5726', lon: '88.3639', tz: 5.5, tzName: 'Asia/Kolkata' },
};
const CHARTS = [
  { id: 'c1', name: 'Test Person', date: '1982-01-15', time: '06:21:00', lat: '47.6062', lon: '-122.3321', tz: -8, locationName: 'Seattle, WA, USA', dst: false },
  { id: 'c2', name: 'Other', date: '1990-05-05', time: '10:00:00', lat: '22.5726', lon: '88.3639', tz: 5.5, locationName: 'Kolkata, West Bengal, India' },
];

const isChartReq = r => /\/api\/v1\/chart$/.test(new URL(r.url()).pathname) && r.method() === 'POST';
const nextChartBody = async (page, action) => {
  const req = page.waitForRequest(isChartReq);
  await action();
  return JSON.parse((await req).postData());
};
const charts = page => page.evaluate(() => JSON.parse(localStorage.getItem('jyotish_charts')));

// Answers prompt/confirm dialogs from a queue: strings for prompts, booleans for confirms.
function dialogs(page, answers) {
  page.on('dialog', d => {
    const a = answers.shift();
    if (d.type() === 'prompt') a === null ? d.dismiss() : d.accept(a ?? d.defaultValue());
    else a === false ? d.dismiss() : d.accept();
  });
}

async function boot(page) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript(({ atlas, charts }) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    if (!localStorage.getItem('jyotish_charts')) {
      localStorage.setItem('jyotish_atlas', JSON.stringify(atlas));
      localStorage.setItem('jyotish_charts', JSON.stringify(charts));
    }
  }, { atlas: ATLAS, charts: CHARTS });
  await page.goto('/');
}

async function openSaved(page, id = 'c1') {
  await page.evaluate((id) => loadChart(id), id);
  await expect(page.locator('#chart text').first()).toBeVisible();
}
// Editor and Build Muhurta moved from Charts to Tools (2026-12-10).
const TOOLS_LABEL = { 'Editor': 'Edit Current Chart (Rectify)', 'Build Muhurta': 'Muhurta Build (Manual)' };
async function menu(page, label) {
  const inTools = label in TOOLS_LABEL;
  await page.locator(inTools ? '#toolsBtn' : '#chartsBtn').click();
  await page.locator(`${inTools ? '#toolsMenu' : '#chartsMenu'} button:text-is("${TOOLS_LABEL[label] || label}")`).click();
}
async function openEditor(page) {
  const body = await nextChartBody(page, () => menu(page, 'Editor'));
  await expect(page.locator('#transitBar')).toHaveClass(/tr-editing/);
  return body;
}
const watermark = page => page.locator('#chart text.edit-watermark');

test('Editor needs a chart; opens in place with Edit watermark, Chart view only', async ({ page }) => {
  await boot(page);
  await page.locator('#toolsBtn').click();
  await expect(page.locator('#menuEditor')).toBeDisabled();
  await page.mouse.click(700, 500);
  await openSaved(page);
  await openEditor(page);
  await expect(page.locator('#trEditTitle')).toHaveText('Editing: Test Person');
  await expect(watermark(page)).toHaveText('Edit');
  await expect(page.locator('#trEditSave')).toBeVisible();
  await expect(page.locator('#trEditSave')).toBeDisabled();
  await expect(page.locator('#trEditClose')).toHaveText('Close');
  await expect(page.locator('#trMoment')).toHaveText('1982-01-15  06:21:00');
  await expect(page.locator('#trLoc')).toHaveValue('Seattle, WA, USA');
  await expect(page.locator('#viewSwitch button').first()).toBeDisabled();
  await expect(page.locator('#divChartTransitOpt')).toBeDisabled();
});

test('stepping re-draws the chart; Save overwrites the saved chart', async ({ page }) => {
  await boot(page);
  await openSaved(page);
  await openEditor(page);
  await page.click('#trUnitSw button[data-unit="minute"]');
  const body = await nextChartBody(page, () => page.locator('#trNextBtn').click());
  expect(body).toMatchObject({ date: '1982-01-15', time: '06:22:00', timezone_offset: -8 });
  await expect(page.locator('#trEditDirty')).toBeVisible();
  await expect(page.locator('#trEditClose')).toHaveText('Cancel');
  await page.locator('#trEditSave').click();
  await expect(page.locator('#trEditDirty')).toBeHidden();
  expect((await charts(page)).find(c => c.id === 'c1')).toMatchObject({ name: 'Test Person', time: '06:22:00' });
  await page.locator('#trEditClose').click();
  await expect(page.locator('#transitBar')).not.toHaveClass(/tr-editing/);
  await expect(watermark(page)).toHaveCount(0);
  await expect(page.locator('#viewSwitch button').first()).toBeEnabled();
});

test('Save as keeps the original and carries on editing the copy', async ({ page }) => {
  await boot(page);
  dialogs(page, ['Test Person rectified']);
  await openSaved(page);
  await openEditor(page);
  await page.click('#trUnitSw button[data-unit="second"]');
  await nextChartBody(page, () => page.locator('#trPrevBtn').click());
  await page.locator('#trEditSaveAs').click();
  await expect(page.locator('#trEditTitle')).toHaveText('Editing: Test Person rectified');
  const cs = await charts(page);
  expect(cs.find(c => c.id === 'c1').time).toBe('06:21:00');
  expect(cs.find(c => c.name === 'Test Person rectified')).toMatchObject({ time: '06:20:59', locationName: 'Seattle, WA, USA' });
  await expect(page.locator('#trEditDirty')).toBeHidden();
});

test('Save as refuses a name already used', async ({ page }) => {
  await boot(page);
  const seen = [];
  page.on('dialog', d => { seen.push(d.type() + ':' + d.message());
    if (d.type() === 'prompt') seen.length < 2 ? d.accept('other') : d.dismiss(); else d.accept(); });
  await openSaved(page);
  await openEditor(page);
  await page.locator('#trEditSaveAs').click();
  await expect.poll(() => seen.length).toBe(3);
  expect(seen[1]).toBe('alert:A chart named "other" already exists. Choose another name.');
  expect((await charts(page)).length).toBe(2);
});

test('Cancel discards the changes and redraws the saved chart', async ({ page }) => {
  await boot(page);
  dialogs(page, [true]);
  await openSaved(page);
  await openEditor(page);
  await nextChartBody(page, () => page.locator('#trNextBtn').click());       // +1 day
  const body = await nextChartBody(page, () => page.locator('#trEditClose').click());
  expect(body).toMatchObject({ date: '1982-01-15', time: '06:21:00' });
  await expect(page.locator('#transitBar')).not.toHaveClass(/tr-editing/);
  expect((await charts(page)).find(c => c.id === 'c1').date).toBe('1982-01-15');
});

test('date change follows the location\'s DST; location change moves the chart', async ({ page }) => {
  await boot(page);
  await openSaved(page);
  await openEditor(page);
  await page.click('#trUnitSw button[data-unit="month"]');
  let body;
  for (let i = 0; i < 6; i++) body = await nextChartBody(page, () => page.locator('#trNextBtn').click());
  expect(body).toMatchObject({ date: '1982-07-15', timezone_offset: -7 });   // PDT
  body = await nextChartBody(page, () => page.selectOption('#trLoc', 'Kolkata, West Bengal, India'));
  expect(body).toMatchObject({ latitude: 22.5726, longitude: 88.3639, timezone_offset: 5.5 });
});

test('Build Muhurta: now, user picks the place; Save as prefilled "Muhurta "', async ({ page }) => {
  await boot(page);
  let promptDefault = null;
  page.on('dialog', d => { if (d.type() === 'prompt') { promptDefault = d.defaultValue(); d.accept('Muhurta wedding'); } else d.accept(); });
  await menu(page, 'Build Muhurta');
  await expect(page.locator('#dlgNewTitle')).toHaveText('Muhurta Build');
  await expect(page.locator('#nName')).toBeHidden();
  await expect(page.locator('#newSubmitBtn')).toHaveText('Start');
  const today = await page.evaluate(() => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; });
  await expect(page.locator('#nDate')).toHaveValue(today);
  await page.locator('#newSubmitBtn').click();
  await expect(page.locator('#newErrMsg')).toHaveText('Pick a location.');
  await page.selectOption('#nAtlas', 'Kolkata, West Bengal, India');
  await expect(page.locator('#nTz')).toHaveValue('5.5');
  await page.locator('#newSubmitBtn').click();
  await expect(page.locator('#transitBar')).toHaveClass(/tr-editing/);
  await expect(page.locator('#trEditTitle')).toHaveText('Building Muhurta');
  await expect(page.locator('#trEditSave')).toBeHidden();
  await expect(page.locator('#trEditDirty')).toBeVisible();          // nothing saved yet
  expect((await charts(page)).length).toBe(2);                        // Start didn't save
  await page.locator('#trEditSaveAs').click();
  await expect(page.locator('#trEditTitle')).toHaveText('Editing: Muhurta wedding');
  expect(promptDefault).toBe('Muhurta ');
  expect((await charts(page)).find(c => c.name === 'Muhurta wedding')).toMatchObject({ locationName: 'Kolkata, West Bengal, India', date: today });
});

test('opening another chart with unsaved edits asks first', async ({ page }) => {
  await boot(page);
  const answers = [false, true];
  page.on('dialog', d => (answers.shift() ? d.accept() : d.dismiss()));
  await openSaved(page);
  await openEditor(page);
  await nextChartBody(page, () => page.locator('#trNextBtn').click());
  await page.evaluate(() => loadChart('c2'));                 // dismissed: stays in the editor
  await expect(page.locator('#transitBar')).toHaveClass(/tr-editing/);
  await expect(page.locator('#trEditTitle')).toHaveText('Editing: Test Person');
  const body = await nextChartBody(page, () => page.evaluate(() => { loadChart('c2'); }));   // accepted
  expect(body).toMatchObject({ date: '1990-05-05' });
  await expect(page.locator('#transitBar')).not.toHaveClass(/tr-editing/);
});

test('editing a Muhurta search result: Save as only; Cancel returns to the result and its navigation', async ({ page }) => {
  await boot(page);
  dialogs(page, [true]);
  await page.evaluate(() => localStorage.setItem('jyotish_muhurta', JSON.stringify([{ dt: '2026-12-20 09:15', loc: 'Kolkata, West Bengal, India' }])));
  await nextChartBody(page, () => page.evaluate(() => loadMuhurtaChart(0)));
  await expect(page.locator('#mNavLabel')).toHaveText('1/1');
  await openEditor(page);
  await expect(page.locator('#trEditTitle')).toHaveText('Building Muhurta');
  await expect(page.locator('#trEditSave')).toBeHidden();
  await expect(page.locator('#mNavLabel')).toBeHidden();
  await expect(page.locator('#trMoment')).toContainText('09:15:00');
  await page.click('#trUnitSw button[data-unit="minute"]');
  await nextChartBody(page, () => page.locator('#trNextBtn').click());
  await page.locator('#trEditClose').click();                     // Cancel (confirm accepted)
  await expect(page.locator('#transitBar')).not.toHaveClass(/tr-editing/);
  await expect(page.locator('#mNavLabel')).toHaveText('1/1');
  expect(await page.evaluate(() => [currentMuhurtaIdx, lastData.birth_data.time])).toEqual([0, '09:15:00']);
});
