const { test, expect } = require('@playwright/test');
const paulFixture = require('./fixtures/paul.json');

// Interface Tweaks > Transit Control Position > Floating (movable)
// (2026-12-11): the transit bar moves into #dlgTransitFloat, a non-modal
// popover dragged by its header. Rows: Now, moment, units / slider, arrows /
// location search / location list. Opens whenever the transit controls (or
// the Chart Editor) would show, at its last dragged position.

const LONG = 'Muhurta_2020_11_20_11_33_Multan, Punjab, Pakistan, a very long saved location name';

async function boot(page, extra = {}) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript(({ LONG, extra }) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_tests_visible', '0');
    localStorage.setItem('jyotish_transit_bar_pos', 'float');
    localStorage.setItem('jyotish_atlas', JSON.stringify({ Home: { lat: '47.0', lon: '-122.0', tz: -8 }, [LONG]: { lat: '30.2', lon: '71.5', tz: 5 } }));
    for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
  }, { LONG, extra });
  await page.setViewportSize({ width: 980, height: 1300 });
  await page.goto('/');
  await page.evaluate((d) => window.renderChart(d), paulFixture);
}
const fl = page => page.locator('#dlgTransitFloat');
async function view(page, name) {
  const wait = name === 'Chart' ? null : page.waitForResponse(r => r.url().includes('/api/v1/chart/transit'));
  await page.locator(`#viewSwitch button:text-is("${name}")`).click();
  if (wait) await wait;
}
const top = (page, sel) => page.locator(sel).evaluate(e => Math.round(e.getBoundingClientRect().top));

test('closed in Chart view; opens with the controls in Transits; closes again in Chart', async ({ page }) => {
  await boot(page);
  await expect(fl(page)).not.toHaveAttribute('open', '');
  await view(page, 'Transits');
  await expect(fl(page)).toHaveAttribute('open', '');
  await expect(page.locator('#trFloatBody > #transitBar')).toHaveCount(1);
  await expect(page.locator('#trFloatTitle')).toHaveText('Transit Control');
  await view(page, 'Chart');
  await expect(fl(page)).not.toHaveAttribute('open', '');
});

test('four rows: Now + moment + units / slider + arrows / search / list', async ({ page }) => {
  await boot(page);
  await view(page, 'Transits');
  const r1 = await top(page, '#trNowBtn');
  expect(Math.abs(await top(page, '#trUnitSw') - r1)).toBeLessThan(10);
  const r2 = await top(page, '#trSlider');
  expect(r2).toBeGreaterThan(r1 + 15);
  expect(Math.abs(await top(page, '#trNextBtn') - r2)).toBeLessThan(10);
  const r3 = await top(page, '#trLocSearch');
  expect(r3).toBeGreaterThan(r2 + 15);
  expect(await top(page, '#trLoc')).toBeGreaterThan(r3 + 15);
});

test('a long saved location name does not widen the popover', async ({ page }) => {
  await boot(page);
  await view(page, 'Transits');
  const w = () => fl(page).evaluate(e => e.getBoundingClientRect().width);
  const before = await w();
  expect(before).toBeLessThan(620);
  await page.locator('#trLoc').selectOption(LONG);
  await expect.poll(w).toBe(before);
  const inside = await page.evaluate(() => document.getElementById('trLoc').getBoundingClientRect().right <= document.getElementById('dlgTransitFloat').getBoundingClientRect().right);
  expect(inside).toBe(true);
});

test('controls work inside it: ▶ steps the transit a day', async ({ page }) => {
  await boot(page);
  await view(page, 'Transits');
  const before = (await page.locator('#trMoment').textContent()).trim().slice(0, 10);
  const wait = page.waitForResponse(r => r.url().includes('/api/v1/chart/transit'));
  await page.locator('#trNextBtn').click();
  await wait;
  await expect.poll(async () => (await page.locator('#trMoment').textContent()).trim().slice(0, 10)).not.toBe(before);
});

test('drag moves it; it reopens where it was left', async ({ page }) => {
  await boot(page);
  await view(page, 'Transits');
  const h = await page.locator('#dlgTransitFloat .dlg-header').boundingBox();
  await page.mouse.move(h.x + 40, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + 240, h.y - 300, { steps: 5 });
  await page.mouse.up();
  const after = await fl(page).boundingBox();
  const saved = JSON.parse(await page.evaluate(() => localStorage.getItem('jyotish_transit_float_xy')));
  expect(Math.abs(saved.x - after.x)).toBeLessThan(2);
  expect(Math.abs(saved.y - after.y)).toBeLessThan(2);
  expect(after.y).toBeLessThan(h.y - 100);                    // it moved up
  await view(page, 'Chart');
  await page.locator('#viewSwitch button:text-is("Both")').click(); // transit already loaded: no fetch
  await expect(fl(page)).toHaveAttribute('open', '');
  const again = await fl(page).boundingBox();
  expect(Math.abs(again.x - after.x)).toBeLessThan(2);
  expect(Math.abs(again.y - after.y)).toBeLessThan(2);
});

test('Chart Editor uses it too, titled Chart Editor', async ({ page }) => {
  await boot(page);
  await page.evaluate(() => openEditor());
  await expect(fl(page)).toHaveAttribute('open', '');
  await expect(page.locator('#trFloatTitle')).toHaveText('Chart Editor');
  await expect(page.locator('#transitBar')).toHaveClass(/tr-editing/);
});

test('light theme: the popover does not dim the page the way a modal dialog does', async ({ page }) => {
  await boot(page, { jyotish_darkreader: '1' });
  const tint = () => page.evaluate(() => getComputedStyle(document.body, '::after').backgroundColor);
  const plain = await tint();
  await view(page, 'Transits');
  await expect(fl(page)).toHaveAttribute('open', '');
  expect(await tint()).toBe(plain);
});

test('switching the tweak back moves the bar under the chart and closes the popover', async ({ page }) => {
  await boot(page);
  await view(page, 'Transits');
  await page.evaluate(() => openTweaks());
  await page.locator('#selTransitBarPos').selectOption('below');
  await expect(fl(page)).not.toHaveAttribute('open', '');
  expect(await page.evaluate(() => document.getElementById('chart').nextElementSibling.id)).toBe('transitBar');
  await expect(page.locator('#transitBar')).toBeVisible();
});

// Pinch-zoomed iPhone Safari reports only the zoomed-in part of the page as
// window.innerWidth/innerHeight. The old drag clamp used those, so once that
// part was narrower than the popover it was pinned and would not drag until
// zoomed back out (end-user report 2026-12-11). Simulated here by making
// innerWidth/innerHeight report a zoomed-in iPhone's visible area.
test('still drags when the browser reports a zoomed-in (tiny) window, as iPhone Safari does', async ({ page }) => {
  await boot(page);
  await view(page, 'Transits');
  await page.evaluate(() => {
    Object.defineProperty(window, 'innerWidth',  { get: () => 300, configurable: true });
    Object.defineProperty(window, 'innerHeight', { get: () => 400, configurable: true });
  });
  const start = await fl(page).boundingBox();
  const h = await page.locator('#dlgTransitFloat .dlg-header').boundingBox();
  await page.mouse.move(h.x + 40, h.y + h.height / 2);
  await page.mouse.down();
  await page.mouse.move(h.x + 240, h.y - 300, { steps: 5 });
  await page.mouse.up();
  const end = await fl(page).boundingBox();
  expect(end.x).toBeGreaterThan(start.x + 150);
  expect(end.y).toBeLessThan(start.y - 250);
});

test('a rotation / resize pulls it back inside the page', async ({ page }) => {
  await boot(page, { jyotish_transit_float_xy: JSON.stringify({ x: 440, y: 1100 }) });
  await view(page, 'Transits');
  await page.setViewportSize({ width: 700, height: 700 });          // e.g. turned to landscape
  await expect.poll(async () => {
    const b = await fl(page).boundingBox();
    return b.x + b.width <= 700.5 && b.y + b.height <= 700.5 && b.x >= 0 && b.y >= 0;
  }).toBe(true);
});
