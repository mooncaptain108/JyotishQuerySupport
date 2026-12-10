const { test, expect } = require('@playwright/test');
const paulFixture = require('./fixtures/paul.json');

// Toolbar rework (2026-12-10, end-user request): Prashna is a toolbar button
// beside the gear; the Lite/Dark word button became a gear-sized sun/moon
// icon so both fit without an extra toolbar row on a phone; Editor and Build
// Muhurta moved from Charts to Tools ("Edit Current Chart (Rectify)", "Muhurta Build
// (Manual)"), leaving Charts with New Chart and Charts only.

async function boot(page, { atlas = { Home: { lat: '47.0', lon: '-122.0', tz: -8 } }, light = false } = {}) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript(({ atlas, light }) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_tests_visible', '0');
    localStorage.setItem('jyotish_atlas', JSON.stringify(atlas));
    localStorage.setItem('jyotish_darkreader', light ? '1' : '0');
  }, { atlas, light });
  await page.goto('/');
}
const dr = page => page.locator('#drBtn');

test('Charts menu holds only New Chart and Charts', async ({ page }) => {
  await boot(page);
  await page.locator('#chartsBtn').click();
  await expect(page.locator('#chartsMenu button')).toHaveText(['New Chart', 'Charts']);
});

test('Tools > Muhurta Build (Manual) opens the Muhurta Build start form and closes the menu', async ({ page }) => {
  await boot(page);
  await page.locator('#toolsBtn').click();
  await page.locator('#menuBuildMuhurta').click();
  await expect(page.locator('#dlgNewTitle')).toHaveText('Muhurta Build');
  await expect(page.locator('#toolsMenu')).not.toHaveClass(/open/);
});

test('Tools > Edit Current Chart (Rectify) needs a chart', async ({ page }) => {
  await boot(page);
  await page.locator('#toolsBtn').click();
  await expect(page.locator('#menuEditor')).toBeDisabled();
  await page.mouse.click(700, 600);
  await page.evaluate((d) => window.renderChart(d), paulFixture);
  await page.locator('#toolsBtn').click();
  await expect(page.locator('#menuEditor')).toBeEnabled();
});

test('Prashna toolbar button: enabled with a location; no Prashna Location set opens Settings', async ({ page }) => {
  await boot(page);
  const btn = page.locator('#prashnaBtn');
  await expect(btn).toBeEnabled();
  await expect(btn).toHaveText('Prashna');
  page.once('dialog', d => d.accept());
  await btn.click();
  await expect(page.locator('#settingsPanel')).toHaveClass(/open/);
});

test('theme button is an icon, not a word; sun while dark, moon while light', async ({ page }) => {
  await boot(page);
  await expect(dr(page)).toHaveText('');
  await expect(dr(page).locator('svg circle')).toHaveCount(1);              // sun
  await expect(dr(page)).toHaveAttribute('title', 'Switch to light theme');
  await dr(page).click();
  await expect(page.locator('body')).toHaveClass(/\blight\b/);
  await expect(dr(page).locator('svg circle')).toHaveCount(0);              // moon
  await expect(dr(page)).toHaveAttribute('title', 'Switch to dark theme');
  await expect(dr(page)).toHaveAttribute('aria-label', 'Switch to dark theme');
  expect(await page.evaluate(() => localStorage.getItem('jyotish_darkreader'))).toBe('1');
  await dr(page).click();
  await expect(page.locator('body')).not.toHaveClass(/\blight\b/);
});

test('saved light theme comes back as the moon icon', async ({ page }) => {
  await boot(page, { light: true });
  await expect(page.locator('body')).toHaveClass(/\blight\b/);
  await expect(dr(page)).toHaveAttribute('title', 'Switch to dark theme');
});

test('theme icon is no wider than the gear and sits beside it with Prashna', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  await page.evaluate((d) => window.renderChart(d), paulFixture);
  const gear = await page.locator('#gearBtn').boundingBox();
  const icon = await dr(page).boundingBox();
  const pr = await page.locator('#prashnaBtn').boundingBox();
  expect(icon.width).toBeLessThanOrEqual(gear.width + 0.5);
  // Same toolbar row as the gear: vertical centres line up.
  for (const b of [icon, pr]) expect(Math.abs((b.y + b.height / 2) - (gear.y + gear.height / 2))).toBeLessThan(4);
});

test('phone width: toolbar stays 3 rows with a chart loaded (measured 121 px before this change)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  await page.evaluate((d) => window.renderChart(d), paulFixture);
  await expect(page.locator('#viewSwitch')).toBeVisible();
  const h = await page.evaluate(() => document.querySelector('.toolbar').getBoundingClientRect().height);
  expect(h).toBeLessThanOrEqual(125);
});

// Phones lay this page out at 980 CSS px (no viewport meta, iPhone and
// Android alike), so 980 is the width that matters. Menu labels bold makes
// the buttons wider; the title shortens to "JQ" to keep one row.
for (const bold of [false, true]) {
  test(`980 px with a chart loaded: toolbar one row, Menu labels bold ${bold ? 'on (title JQ)' : 'off (full title)'}`, async ({ page }) => {
    await page.setViewportSize({ width: 980, height: 600 });
    await boot(page);
    await page.evaluate((bold) => document.body.classList.toggle('tw-menu-bold', bold), bold);
    await page.evaluate((d) => window.renderChart(d), paulFixture);
    const title = page.locator('.toolbar .app-title');
    await expect(title).toHaveText(bold ? 'JQ' : 'Jyotish Query', { useInnerText: true });
    const gear = await page.locator('#gearBtn').boundingBox();
    const help = await page.locator('#helpDropdown > .tb-btn').boundingBox();
    expect(Math.abs((help.y + help.height / 2) - (gear.y + gear.height / 2))).toBeLessThan(4);
  });
}

// The theme switch used to redraw only the natal wheel (renderChart), so in
// Transits or Both the chart lost its transit planets while the view switch
// still showed Transits/Both. Now it repaints whatever view is showing.
for (const view of ['Transits', 'Both']) {
  test(`theme switch keeps the ${view} view on screen`, async ({ page }) => {
    await boot(page);
    await page.evaluate((d) => window.renderChart(d), paulFixture);
    const transit = page.waitForResponse(r => r.url().includes('/api/v1/chart/transit'));
    await page.locator(`#viewSwitch button:text-is("${view}")`).click();
    await transit;
    // Both views draw a "Transit" watermark on the wheel; the natal one doesn't.
    const mark = page.locator('#chart text', { hasText: /^Transit$/ });
    await expect(mark).toHaveCount(1);
    await dr(page).click();                                    // to light
    await expect(page.locator('body')).toHaveClass(/\blight\b/);
    await expect(mark).toHaveCount(1);
    await expect(page.locator('#viewSwitch .tb-btn.on')).toHaveText(view);
    await dr(page).click();                                    // back to dark
    await expect(mark).toHaveCount(1);
  });
}
