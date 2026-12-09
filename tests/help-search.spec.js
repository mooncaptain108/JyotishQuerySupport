const { test, expect } = require('@playwright/test');

// Help > Search Help (2026-12-09): searches every help page in the browser.
// A paragraph / list item / heading matches when it holds every word typed
// (any order, case ignored). Results are grouped by page, Analysis Rules
// last; tapping one opens the page scrolled to it with the words marked.

async function boot(page) {
  await page.route('**/static/Open.md**', r => r.fulfill({ body: '# Jyotish Query\n\nWelcome.' }));
  await page.addInitScript(() => localStorage.setItem('jyotish_hide_welcome', '1'));
  await page.goto('/');
}
async function openSearch(page) {
  await page.locator('#helpDropdown > button, button:text-is("Help ▾")').first().click();
  const first = page.locator('#helpMenu button').first();
  await expect(first).toHaveText('Search Help…');
  await first.click();
  await expect(page.locator('#dlgHelpSearch')).toBeVisible();
}
async function search(page, q) {
  await page.fill('#hsBox', q);
  await page.press('#hsBox', 'Enter');
  await expect(page.locator('#hsStatus')).not.toHaveText(/Searching|^$/);
}
const pages = page => page.locator('#hsResults .hs-page').allTextContents();

test('Search Help is the first Help menu item and opens with the field ready to type', async ({ page }) => {
  await boot(page);
  await openSearch(page);
  await expect(page.locator('#hsBox')).toBeFocused();
});

test('every result holds all the words, marked, grouped by page', async ({ page }) => {
  await boot(page);
  await openSearch(page);
  await search(page, 'ARROWS unit');
  expect(await pages(page)).toContain('Transit Control');
  const hits = page.locator('#hsResults .hs-hit');
  expect(await hits.count()).toBeGreaterThan(0);
  for (const t of await hits.allTextContents()) {
    expect(t.toLowerCase()).toContain('arrows');
    expect(t.toLowerCase()).toContain('unit');
  }
  expect(await page.locator('#hsResults .hs-hit mark').count()).toBeGreaterThan(1);
  await expect(page.locator('#hsStatus')).toHaveText(/^\d+ match(es)? on \d+ pages?\.$/);
});

test('Analysis Rules results come last', async ({ page }) => {
  await boot(page);
  await openSearch(page);
  await search(page, 'moon');
  const p = await pages(page);
  expect(p.length).toBeGreaterThan(1);
  expect(p[p.length - 1]).toBe('Analysis Rules');
});

test('a long page shows five results, then "more on this page" shows the rest', async ({ page }) => {
  await boot(page);
  await openSearch(page);
  await search(page, 'the');
  const more = page.locator('#hsResults .hs-more').first();
  await expect(more).toHaveText(/^\d+ more on this page…$/);
  const n = Number((await more.textContent()).match(/\d+/)[0]);
  const before = await page.locator('#hsResults .hs-hit').count();
  await more.click();
  await expect(page.locator('#hsResults .hs-hit')).toHaveCount(before + n);
});

test('tapping a result opens the page at that spot, words marked; the search is still there after', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(page);
  await openSearch(page);
  await search(page, 'favorites alphabetical');
  const hit = page.locator('#hsResults .hs-hit').first();
  await expect(hit).toBeVisible();
  await hit.click();
  const dlg = page.locator('#dlgHelpCustomLoc');
  await expect(dlg).toBeVisible();
  const mark = dlg.locator('mark.hs-mark').first();
  await expect(mark).toBeVisible();
  await expect(mark).toBeInViewport();
  expect((await dlg.locator('mark.hs-mark').allTextContents()).map(t => t.toLowerCase())).toEqual(expect.arrayContaining(['favorites']));
  await dlg.locator('.dlg-footer button:text-is("Close")').click();
  await expect(page.locator('#dlgHelpSearch')).toBeVisible();
  await expect(page.locator('#hsResults .hs-hit').first()).toBeVisible();
  // Opened normally later, the page has no marks left over.
  await page.evaluate(() => { document.getElementById('dlgHelpSearch').close(); openHelpCustomLoc(); });
  await expect(page.locator('#helpCustomLocContent')).toContainText('Favorites');
  await expect(page.locator('#helpCustomLocContent mark')).toHaveCount(0);
});

test('a result on a page that is still loading lands once it arrives (Not Recommended Signs, About)', async ({ page }) => {
  await boot(page);
  await openSearch(page);
  for (const [title, dlgId] of [['Not Recommended Signs', 'dlgNotRecommended'], ['About', 'dlgAbout']]) {
    // a word from the first matching block of that page
    const word = await page.evaluate(async (title) => {
      const idx = await helpSearchIndex();
      const e = idx.find(x => x.doc.title === title);
      return e.blocks.find(b => /[a-z]{6,}/i.test(b.text)).text.match(/[A-Za-z]{6,}/)[0];
    }, title);
    await search(page, word);
    const group = page.locator('#hsResults .hs-page', { hasText: title });
    await expect(group).toHaveCount(1);
    await page.locator(`#hsResults .hs-hit[data-doc="${await page.evaluate(t => HELP_SEARCH_DOCS.findIndex(d => d.title === t), title)}"]`).first().click();
    await expect(page.locator('#' + dlgId + ' mark.hs-mark').first()).toBeVisible();
    await page.evaluate(id => document.getElementById(id).close(), dlgId);
  }
});

test('no matches says so', async ({ page }) => {
  await boot(page);
  await openSearch(page);
  await search(page, 'zzqqxx');
  await expect(page.locator('#hsStatus')).toHaveText('No matches.');
  await expect(page.locator('#hsResults .hs-hit')).toHaveCount(0);
});

test('Help > Mobile opens the home-screen page, and search finds it', async ({ page }) => {
  await boot(page);
  await page.locator('#helpDropdown > .tb-btn').click();
  await page.locator('#helpMenu button:text-is("Mobile")').click();
  await expect(page.locator('#dlgHelpMobile')).toBeVisible();
  await expect(page.locator('#helpMobileContent')).toContainText('Add to Home Screen');
  await expect(page.locator('#helpMobileContent')).toContainText('Install app');
  await page.evaluate(() => document.getElementById('dlgHelpMobile').close());
  await openSearch(page);
  await search(page, 'home screen');
  expect(await pages(page)).toContain('Mobile');
});
