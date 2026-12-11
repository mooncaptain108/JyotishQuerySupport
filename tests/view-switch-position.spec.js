const { test, expect } = require('@playwright/test');
const paulFixture = require('./fixtures/paul.json');

// Interface Tweaks > View Switch Position (2026-12-10): the Chart | Transits
// | Both switch on the menu bar (default) or below the main chart, inside its
// frame: centred in the SVG's bottom margin (under the square), absolutely
// positioned so the chart panel keeps its size, scaled to that margin.

async function boot(page, pos) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript((pos) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_tests_visible', '0');
    localStorage.setItem('jyotish_atlas', JSON.stringify({ Home: { lat: '47.0', lon: '-122.0', tz: -8 } }));
    if (pos) localStorage.setItem('jyotish_view_switch_pos', pos);
  }, pos);
  await page.setViewportSize({ width: 980, height: 1200 });
  await page.goto('/');
  await page.evaluate((d) => window.renderChart(d), paulFixture);
  await expect(page.locator('#viewSwitch')).toBeVisible();
}

// Switch box vs the chart: square bottom, SVG bottom, centre offset, panel height.
const geometry = page => page.evaluate(() => {
  const svg = document.getElementById('chart').getBoundingClientRect();
  const vs = document.getElementById('viewSwitch').getBoundingClientRect();
  const sq = [...document.querySelectorAll('#chart line, #chart polygon')]
    .reduce((m, e) => Math.max(m, e.getBoundingClientRect().bottom), 0);
  return { sqBottom: sq, svgBottom: svg.bottom, vsTop: vs.top, vsBottom: vs.bottom,
           centreOff: (vs.left + vs.width / 2) - (svg.left + svg.width / 2),
           areaH: document.getElementById('chartArea').getBoundingClientRect().height };
});

test('default: switch on the menu bar, after Atlas', async ({ page }) => {
  await boot(page);
  await expect(page.locator('.toolbar #viewSwitch')).toHaveCount(1);
  expect(await page.evaluate(() => document.getElementById('viewSwitch').previousElementSibling.id)).toBe('atlasDropdown');
});

test('below: inside the chart frame, under the square, centred; chart panel same size', async ({ page }) => {
  await boot(page);
  const before = await geometry(page);
  await page.evaluate(() => { localStorage.setItem('jyotish_view_switch_pos', 'below'); placeViewSwitch(); });
  await expect(page.locator('#chartArea > #viewSwitch')).toHaveCount(1);
  await expect(page.locator('.toolbar #viewSwitch')).toHaveCount(0);
  const g = await geometry(page);
  expect(g.vsTop).toBeGreaterThanOrEqual(g.sqBottom);
  expect(g.vsBottom).toBeLessThanOrEqual(g.svgBottom);
  expect(Math.abs(g.centreOff)).toBeLessThan(1.5);
  expect(g.areaH).toBe(before.areaH);
});

test('below: still switches views, and follows the chart when the Transit Control sits above it', async ({ page }) => {
  await boot(page, 'below');
  await page.locator('#viewSwitch button:text-is("Transits")').click();
  await expect(page.locator('#viewSwitch .tb-btn.on')).toHaveText('Transits');
  await expect(page.locator('#transitBar')).toBeVisible();
  await page.evaluate(() => { localStorage.setItem('jyotish_transit_bar_pos', 'above'); placeTransitBar(); });
  const g = await geometry(page);
  expect(g.vsTop).toBeGreaterThanOrEqual(g.sqBottom);
  expect(g.vsBottom).toBeLessThanOrEqual(g.svgBottom);
});

test('below: scales down to fit a small chart', async ({ page }) => {
  await boot(page, 'below');
  await page.setViewportSize({ width: 1280, height: 600 });
  await expect.poll(async () => { const g = await geometry(page); return g.vsBottom <= g.svgBottom && g.vsTop >= g.sqBottom; }).toBe(true);
});

test('Interface Tweaks select: shows the saved choice, moves the switch both ways', async ({ page }) => {
  await boot(page, 'below');
  await page.evaluate(() => openTweaks());
  const sel = page.locator('#selViewSwitchPos');
  await expect(sel).toHaveValue('below');
  await sel.selectOption('menubar');
  await expect(page.locator('.toolbar #viewSwitch')).toHaveCount(1);
  expect(await page.evaluate(() => localStorage.getItem('jyotish_view_switch_pos'))).toBe('menubar');
  await expect(page.locator('#viewSwitch')).not.toHaveClass(/vs-below/);
  await sel.selectOption('below');
  await expect(page.locator('#chartArea > #viewSwitch')).toHaveCount(1);
});

// View Switch > Green labels (2026-12-11): unselected views green, the
// selected one keeps its gold; works in both positions, with bold menus and
// in the light theme.
const GREEN_DARK = 'rgb(112, 192, 112)', GREEN_LIGHT = 'rgb(32, 96, 32)';
const colours = page => page.locator('#viewSwitch .tb-btn').evaluateAll(bs => bs.map(b => [b.textContent, b.classList.contains('on'), getComputedStyle(b).color]));

for (const pos of ['menubar', 'below']) {
  test(`Green labels (${pos}): unselected views green, selected stays gold`, async ({ page }) => {
    await boot(page, pos);
    await page.evaluate(() => openTweaks());
    await page.locator('#chkTwVsGreen').check();
    expect(await page.evaluate(() => localStorage.getItem('jyotish_tw_vs_green'))).toBe('1');
    for (const [, on, c] of await colours(page)) {
      if (on) expect(c).toBe('rgb(201, 168, 76)');
      else expect(c).toBe(GREEN_DARK);
    }
  });
}

test('Green labels: still green with Menu labels bold, and in the light theme', async ({ page }) => {
  await boot(page, 'below');
  await page.evaluate(() => { document.body.classList.add('tw-vs-green', 'tw-menu-bold'); });
  for (const [, on, c] of await colours(page)) if (!on) expect(c).toBe(GREEN_DARK);
  await page.evaluate(() => toggleDarkReader());
  for (const [, on, c] of await colours(page)) if (!on) expect(c).toBe(GREEN_LIGHT);
});

test('Green labels off by default', async ({ page }) => {
  await boot(page, 'below');
  for (const [, , c] of await colours(page)) { expect(c).not.toBe(GREEN_DARK); }
});
