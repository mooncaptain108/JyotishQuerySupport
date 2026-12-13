const { test, expect } = require('@playwright/test');

// Interface Tweaks > Menus & panels > Black background (dark theme)
// (end-user request 2026-12-13): menu bar, panels, inner boxes, controls and
// the charts' own fills black; the page behind the panels dark grey #2a2a2a
// so the gaps between them still divide the panels. Highlights keep their
// colours. No effect in the light theme.

const BLACK = 'rgb(0, 0, 0)', GREY = 'rgb(42, 42, 42)';

async function boot(page, { on = true, light = false } = {}) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# x' }));
  await page.addInitScript(({ on, light }) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_tests_visible', '0');
    if (on) localStorage.setItem('jyotish_tw_black_bg', '1');
    localStorage.setItem('jyotish_darkreader', light ? '1' : '0');
    localStorage.setItem('jyotish_atlas', JSON.stringify({ Home: { lat: '47.6', lon: '-122.3', tz: -8 } }));
    localStorage.setItem('jyotish_charts', JSON.stringify([{ id: 'c1', name: 'Test Person', date: '1982-11-02', time: '14:30:00', lat: '47.6', lon: '-122.3', tz: -8, locationName: 'Home' }]));
  }, { on, light });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/');
  await page.evaluate(() => loadChart('c1'));
  await expect(page.locator('#d9Chart polygon').first()).toBeAttached();
}
const bg = (page, sel) => page.locator(sel).first().evaluate(e => getComputedStyle(e).backgroundColor);
const svgFills = page => page.evaluate(() => [...new Set([...document.querySelectorAll('#chart rect, #chart polygon, #d9Chart rect, #d9Chart polygon')]
  .map(e => getComputedStyle(e).fill).filter(f => f !== 'none'))]);

test('on: page grey between panels; menu bar, panels and boxes black; charts black', async ({ page }) => {
  await boot(page);
  expect(await bg(page, 'body')).toBe(GREY);
  for (const sel of ['.toolbar', '#dashaPanel', '#dashaInner', '#rashiBox', '#rashiInner', '.dasha-hdr-btns button'])
    expect(await bg(page, sel), sel).toBe(BLACK);
  expect(await svgFills(page)).toEqual([BLACK]);
});

test('on: highlights keep their colours (current Dasha row, selected view)', async ({ page }) => {
  await boot(page);
  expect(await bg(page, '.dr-now')).not.toBe(BLACK);
  expect(await bg(page, '#viewSwitch .tb-btn.on')).not.toBe(BLACK);
});

test('on: transit controls black too', async ({ page }) => {
  await boot(page);
  await page.locator('#viewSwitch button:text-is("Transits")').click();
  await expect(page.locator('#chart text', { hasText: /^Transit$/ })).toHaveCount(1);
  for (const sel of ['#trUnitSw', '#trLoc', '#trLocSearch']) expect(await bg(page, sel), sel).toBe(BLACK);
  expect(await svgFills(page)).toEqual([BLACK]);
});

test('checkbox switches it live, both ways, and repaints the charts', async ({ page }) => {
  await boot(page, { on: false });
  expect(await bg(page, 'body')).not.toBe(GREY);
  expect(await svgFills(page)).not.toContain(BLACK);
  await page.evaluate(() => openTweaks());
  await page.locator('#chkTwBlackBg').check();
  expect(await page.evaluate(() => localStorage.getItem('jyotish_tw_black_bg'))).toBe('1');
  expect(await bg(page, 'body')).toBe(GREY);
  await expect.poll(() => svgFills(page)).toEqual([BLACK]);
  await page.locator('#chkTwBlackBg').uncheck();
  expect(await bg(page, 'body')).not.toBe(GREY);
  await expect.poll(() => svgFills(page)).not.toContain(BLACK);
});

test('light theme: no effect', async ({ page }) => {
  await boot(page, { light: true });
  expect(await bg(page, 'body')).not.toBe(GREY);
  expect(await bg(page, '.toolbar')).not.toBe(BLACK);
  expect(await svgFills(page)).not.toContain(BLACK);
});

// Same checkbox also turns every popover a very dark navy (#0a1024).
const NAVY = 'rgb(10, 16, 36)';

test('on: popovers dark navy; selected Analysis tab still stands out', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => openAnalysisDialog());
  await expect(page.locator('#dlgAnalysis')).toBeVisible();
  expect(await bg(page, '#dlgAnalysis')).toBe(NAVY);
  const active = await bg(page, '.an-tabs button.active');
  expect(active).not.toBe(NAVY);
  expect(active).not.toBe('rgba(0, 0, 0, 0)');
});

test('on: Locations popover and its sticky header navy', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => openAtlasLocationsDialog());
  await expect(page.locator('#dlgAtlasLocations')).toBeVisible();
  expect(await bg(page, '#dlgAtlasLocations')).toBe(NAVY);
  expect(await bg(page, '#dlgAtlasLocations .atlas-list thead th')).toBe(NAVY);
});

test('off / light theme: popovers keep their usual colour', async ({ page }) => {
  await boot(page, { on: false });
  await page.evaluate(() => openAnalysisDialog());
  expect(await bg(page, '#dlgAnalysis')).toBe('rgb(30, 42, 72)');
});
