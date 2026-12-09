const { test, expect } = require('@playwright/test');

// Dialog dragging (makeDraggable) uses pointer events + touch-action:none on
// .dlg-header, so a finger drag moves the dialog on phones/tablets as well as
// a mouse drag on desktop. It used to be mouse-only: touch did nothing.

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('jyotish_hide_welcome', '1'));
  await page.route('**/static/Open.md**', route =>
    route.fulfill({ body: '# Jyotish Query\n\nWelcome.' })
  );
  await page.goto('/');
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(() => document.getElementById('dlgEphemeris').showModal());
});

async function headerPoint(page) {
  const b = await page.locator('#dlgEphemeris .dlg-header h2').boundingBox();
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

async function dlgPos(page) {
  const b = await page.locator('#dlgEphemeris').boundingBox();
  return { x: b.x, y: b.y };
}

test('mouse drag on the header moves the dialog', async ({ page }) => {
  const before = await dlgPos(page);
  const p = await headerPoint(page);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x + 60, p.y + 40, { steps: 5 });
  await page.mouse.up();
  const after = await dlgPos(page);
  expect(after.x - before.x).toBeCloseTo(60, 0);
  expect(after.y - before.y).toBeCloseTo(40, 0);
});

test('touch drag on the header moves the dialog', async ({ page }) => {
  expect(await page.evaluate(() =>
    getComputedStyle(document.querySelector('#dlgEphemeris .dlg-header')).touchAction)).toBe('none');

  const before = await dlgPos(page);
  const p = await headerPoint(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }],
  });
  await touch('touchStart', p.x, p.y);
  for (let i = 1; i <= 5; i++) await touch('touchMove', p.x + 12 * i, p.y + 8 * i);
  await touch('touchEnd');
  const after = await dlgPos(page);
  expect(after.x - before.x).toBeCloseTo(60, 0);
  expect(after.y - before.y).toBeCloseTo(40, 0);
});

test('tapping ✕ still closes the dialog', async ({ page }) => {
  await page.locator('#dlgEphemeris .dlg-close-x').click();
  await expect(page.locator('#dlgEphemeris')).not.toBeVisible();
});

// Every dialog with a title bar is draggable -- a hand-kept list used to miss
// new ones (Search Help, Export, Import confirm, Atlas duplicate, Tidy up).
test('every dialog with a title bar can be dragged', async ({ page }) => {
  await page.evaluate(() => document.getElementById('dlgEphemeris').close());
  const ids = await page.evaluate(() => [...document.querySelectorAll('dialog')]
    .filter(d => d.querySelector('.dlg-header')).map(d => d.id));
  expect(ids).toEqual(expect.arrayContaining(['dlgHelpSearch', 'dlgExport', 'dlgImportConfirm', 'dlgAtlasDup', 'dlgAtlasTidy']));
  const stuck = [];
  for (const id of ids) {
    await page.evaluate(id => document.getElementById(id).showModal(), id);
    const dlg = page.locator('#' + id);
    const h = await dlg.locator('.dlg-header').boundingBox();
    const before = await dlg.boundingBox();
    const x = h.x + 8, y = h.y + h.height / 2;           // the bar's left end, clear of any ✕
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y + 20, { steps: 3 });
    await page.mouse.up();
    const after = await dlg.boundingBox();
    if (Math.abs(after.x - before.x - 30) > 2 || Math.abs(after.y - before.y - 20) > 2) stuck.push(id);
    await page.evaluate(id => document.getElementById(id).close(), id);
  }
  expect(stuck).toEqual([]);
});
