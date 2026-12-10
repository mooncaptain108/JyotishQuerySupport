const { test, expect } = require('@playwright/test');
const paulFixture = require('./fixtures/paul.json');

// Toolbar (2026-12-07): the View menu became an always-visible
// Chart | Transits | Both switch, and Muhurta + Ephemeris Report moved into a
// Tools menu (replacing the Muhurta button). Same toolbar height as before. 2026-12-10: Tools also holds Muhurta Build and
// Edit Current Chart (Rectify) (see toolbar-prashna-theme.spec.js).

async function boot(page, { atlas = { Home: { lat: '47.0', lon: '-122.0', tz: -8 } } } = {}) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript((atlas) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_atlas', JSON.stringify(atlas));
  }, atlas);
  await page.goto('/');
}
const loadChart = page => page.evaluate((d) => window.renderChart(d), paulFixture);
const onView = page => page.locator('#viewSwitch .tb-btn.on');

test('switch hidden until a chart is loaded, then shows Chart selected', async ({ page }) => {
  await boot(page);
  await expect(page.locator('#viewSwitch')).toBeHidden();
  await loadChart(page);
  await expect(page.locator('#viewSwitch')).toBeVisible();
  await expect(onView(page)).toHaveText('Chart');
  await expect(onView(page)).toHaveAttribute('aria-pressed', 'true');
});

test('one click changes the view; highlight follows, also when changed elsewhere', async ({ page }) => {
  await boot(page);
  await loadChart(page);
  const transit = page.waitForResponse(r => r.url().includes('/api/v1/chart/transit'));
  await page.locator('#viewSwitch button:text-is("Transits")').click();
  await transit;
  await expect(onView(page)).toHaveText('Transits');
  await expect(page.locator('#transitBar')).toBeVisible();
  await page.locator('#viewSwitch button:text-is("Both")').click();
  await expect(onView(page)).toHaveText('Both');
  expect(await page.evaluate(() => chartViewMode)).toBe('both');
  await page.evaluate(() => setChartViewMode('chart'));          // e.g. from code paths, not the switch
  await expect(onView(page)).toHaveText('Chart');
  await expect(page.locator('#viewSwitch .tb-btn.on')).toHaveCount(1);
});

test('selected view stays gold with Menu labels bold on', async ({ page }) => {
  await boot(page);
  await loadChart(page);
  await page.evaluate(() => document.body.classList.add('tw-menu-bold'));
  expect(await onView(page).evaluate(e => getComputedStyle(e).color)).toBe('rgb(201, 168, 76)');
});

test('Tools menu: Muhurta Search/Build, Edit Current Chart (Rectify), Ephemeris Report; Ephemeris needs a chart', async ({ page }) => {
  await boot(page);
  await page.locator('#toolsBtn').click();
  await expect(page.locator('#toolsMenu button')).toHaveText(['Muhurta Search (Automated)', 'Muhurta Build (Manual)', 'Edit Current Chart (Rectify)', 'Ephemeris Report']);
  await expect(page.locator('#muhurtaBtn')).toBeEnabled();
  await expect(page.locator('#ephemerisBtn')).toBeDisabled();
  await page.mouse.click(700, 600);
  await loadChart(page);
  await page.locator('#toolsBtn').click();
  await expect(page.locator('#ephemerisBtn')).toBeEnabled();
  await page.locator('#ephemerisBtn').click();
  await expect(page.locator('#dlgEphemeris')).toBeVisible();
  await expect(page.locator('#toolsMenu')).not.toHaveClass(/open/);
});

test('Tools > Muhurta opens the Muhurta dialog', async ({ page }) => {
  await boot(page);
  await page.locator('#toolsBtn').click();
  await page.locator('#muhurtaBtn').click();
  await expect(page.locator('#dlgMuhurta')).toBeVisible();
});

test('Tools > Muhurta disabled with an empty Atlas', async ({ page }) => {
  await boot(page, { atlas: {} });
  await page.locator('#toolsBtn').click();
  await expect(page.locator('#muhurtaBtn')).toBeDisabled();
  await expect(page.locator('#muhurtaBtn')).toHaveAttribute('title', 'Add a location in the Atlas first');
  await expect(page.locator('#menuBuildMuhurta')).toBeDisabled();
  await expect(page.locator('#prashnaBtn')).toBeDisabled();
});

test('toolbar stays one row on a phone-width page (Tests hidden)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('jyotish_tests_visible', '0'));
  await page.setViewportSize({ width: 980, height: 440 });
  await boot(page);
  const h = () => page.evaluate(() => document.querySelector('.toolbar').getBoundingClientRect().height);
  const before = await h();          // no chart yet: switch hidden
  await loadChart(page);
  await expect(page.locator('#viewSwitch')).toBeVisible();
  expect(await h()).toBe(before);    // switch shown: no second row
});
