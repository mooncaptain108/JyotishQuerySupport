const { test, expect, devices } = require('@playwright/test');
const paulFixture = require('./fixtures/paul.json');

// Interface Tweaks > Dialogs > Analysis tab labels green (mobile, dark theme),
// end-user request 2026-12-06: unselected Analysis tab labels green
// (#70c070, the app's .c-green) instead of grey. Touch devices + dark theme
// only; the checkbox is hidden with a mouse.

const GREEN = 'rgb(112, 192, 112)';
const GREY = 'rgb(128, 128, 152)';         // .an-tabs button default (#808098)
// Full-page screenshots: an element screenshot under phone emulation painted
// the tabs with the default grey even though the computed colour was green.
const SHOTS = process.env.TAB_SHOTS;      // folder to save screenshots

async function openAnalysis(page, { green, light = false }) {
  await page.route('**/static/Open.md**', route => route.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript(({ green, light }) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_tw_an_tab_green', green ? '1' : '0');
    localStorage.setItem('jyotish_darkreader', light ? '1' : '0');
  }, { green, light });
  await page.goto('/');
  await page.evaluate((d) => window.renderChart(d), paulFixture);
  await page.evaluate(() => openAnalysisDialog());
  await expect(page.locator('#analysisTabs')).toBeVisible();
}

const tabColor = (page, sel) => page.locator(`#analysisTabs button${sel}`).first()
  .evaluate(el => getComputedStyle(el).color);

test.describe('phone (touch)', () => {
  const { defaultBrowserType, ...pixel } = devices['Pixel 7'];
  test.use(pixel);

  test('on, dark: unselected tabs green, selected tab stays gold', async ({ page }) => {
    await openAnalysis(page, { green: true });
    expect(await tabColor(page, ':not(.active)')).toBe(GREEN);
    expect(await tabColor(page, '.active')).toBe('rgb(201, 168, 76)');
    // Switching tabs moves the green with it.
    await page.locator('#analysisTabs button[data-tab="transits"]').click();
    expect(await tabColor(page, '[data-tab="chart"]')).toBe(GREEN);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/tabs-green.png` });
  });

  test('off, dark: unselected tabs grey', async ({ page }) => {
    await openAnalysis(page, { green: false });
    expect(await tabColor(page, ':not(.active)')).toBe(GREY);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/tabs-grey.png` });
  });

  test('on, light theme: no effect', async ({ page }) => {
    await openAnalysis(page, { green: true, light: true });
    expect(await tabColor(page, ':not(.active)')).toBe('rgb(90, 88, 96)');
  });

  test('checkbox shown in Interface Tweaks > Dialogs', async ({ page }) => {
    await openAnalysis(page, { green: false });
    await page.evaluate(() => { document.getElementById('dlgAnalysis').close(); openTweaks(); });
    await expect(page.locator('#twAnTabGreenRow')).toBeVisible();
    await page.locator('#chkTwAnTabGreen').check();
    expect(await page.evaluate(() => localStorage.getItem('jyotish_tw_an_tab_green'))).toBe('1');
    await expect(page.locator('body')).toHaveClass(/tw-an-tab-green/);
  });
});

test.describe('desktop (mouse)', () => {
  test('checkbox hidden, and the setting has no effect', async ({ page }) => {
    await openAnalysis(page, { green: true });
    expect(await tabColor(page, ':not(.active)')).toBe(GREY);
    await page.evaluate(() => { document.getElementById('dlgAnalysis').close(); openTweaks(); });
    await expect(page.locator('#twAnTabGreenRow')).toBeHidden();
  });
});
