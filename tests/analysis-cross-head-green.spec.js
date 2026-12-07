const { test, expect, devices } = require('@playwright/test');
const paulFixture = require('./fixtures/paul.json');

// Interface Tweaks > Dialogs > "Analysis for Chart & Transits - Green Section
// headers" (2026-12-07): the Transit over Natal / Natal over Transit /
// Transit over Transit headings turn from brown to the app's green, in both
// themes, on every device. It replaced a short-lived tweak (0.1.10) that
// greened the unselected tab labels -- a misread request -- so the tab labels
// must stay grey and that old setting is dropped.

const GREEN = 'rgb(112, 192, 112)', GREEN_LIGHT = 'rgb(32, 96, 32)';
const BROWN = 'rgb(200, 160, 96)', BROWN_LIGHT = 'rgb(122, 80, 16)';
const TAB_GREY = 'rgb(128, 128, 152)';
const HEADS = ['Transit over Natal', 'Natal over Transit', 'Transit over Transit'];

async function openChartAndTransits(page, { on, light = false, extra = {} }) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript(({ on, light, extra }) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_tw_ct_hdr_green', on ? '1' : '0');
    localStorage.setItem('jyotish_darkreader', light ? '1' : '0');
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, { on, light, extra });
  await page.goto('/');
  await page.evaluate((d) => window.renderChart(d), paulFixture);
  await page.evaluate(() => seedTransitFromBirth());
  await expect.poll(() => page.evaluate(() => !!transitAnalysis)).toBe(true);
  await page.evaluate(() => openAnalysisDialog());
  await page.locator('#analysisTabs button[data-tab="both"]').click();
  await expect(page.locator('#analysisContent .an-cross-head')).toHaveCount(3);
}

const headColors = page => page.locator('#analysisContent .an-cross-head')
  .evaluateAll(els => els.map(e => [e.textContent.trim(), getComputedStyle(e).color]));
const otherTabColor = page => page.locator('#analysisTabs button:not(.active)').first()
  .evaluate(el => getComputedStyle(el).color);

test('on: the three Chart & Transits headers are green; tab labels stay grey', async ({ page }) => {
  await openChartAndTransits(page, { on: true });
  expect(await headColors(page)).toEqual(HEADS.map(h => [h, GREEN]));
  expect(await otherTabColor(page)).toBe(TAB_GREY);
});

test('off: headers keep their brown', async ({ page }) => {
  await openChartAndTransits(page, { on: false });
  expect(await headColors(page)).toEqual(HEADS.map(h => [h, BROWN]));
});

test('light theme: on gives the light-theme green, off the light brown', async ({ page }) => {
  await openChartAndTransits(page, { on: true, light: true });
  expect(await headColors(page)).toEqual(HEADS.map(h => [h, GREEN_LIGHT]));
  await page.evaluate(() => document.body.classList.remove('tw-ct-hdr-green'));
  expect(await headColors(page)).toEqual(HEADS.map(h => [h, BROWN_LIGHT]));
});

test('only those headers: House Strengths heading in the Chart tab is untouched', async ({ page }) => {
  await openChartAndTransits(page, { on: true });
  await page.locator('#analysisTabs button[data-tab="chart"]').click();
  const c = await page.locator('#analysisContent .an-section-head').first().evaluate(e => getComputedStyle(e).color);
  expect(c).not.toBe(GREEN);
});

test('checkbox shown on desktop and saves its setting; the old tab setting is dropped', async ({ page }) => {
  await openChartAndTransits(page, { on: false, extra: { jyotish_tw_an_tab_green: '1' } });
  expect(await page.evaluate(() => localStorage.getItem('jyotish_tw_an_tab_green'))).toBeNull();
  expect(await headColors(page)).toEqual(HEADS.map(h => [h, BROWN]));   // old setting didn't carry over
  await page.evaluate(() => { document.getElementById('dlgAnalysis').close(); openTweaks(); });
  await expect(page.locator('#chkTwCtHdrGreen')).toBeVisible();
  await page.locator('#chkTwCtHdrGreen').check();
  expect(await page.evaluate(() => localStorage.getItem('jyotish_tw_ct_hdr_green'))).toBe('1');
});

test.describe('phone', () => {
  const { defaultBrowserType, ...pixel } = devices['Pixel 7'];
  test.use(pixel);
  test('works the same on a phone; tab labels stay grey', async ({ page }) => {
    await openChartAndTransits(page, { on: true });
    expect(await headColors(page)).toEqual(HEADS.map(h => [h, GREEN]));
    expect(await otherTabColor(page)).toBe(TAB_GREY);
    if (process.env.HDR_SHOTS) await page.screenshot({ path: `${process.env.HDR_SHOTS}/hdr-phone.png`, fullPage: false });
  });
});
