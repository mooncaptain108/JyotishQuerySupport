const { test, expect } = require('@playwright/test');

// Build version (image version + git commit) from /api/v1/version, shown in
// Settings, Help > About and Help > Report Errors. Mocked here so the test
// doesn't depend on which build is running.

const SHOTS = process.env.VERSION_SHOTS; // set to a folder to save screenshots

async function setup(page, body) {
  await page.route('**/static/Open.md**', route =>
    route.fulfill({ body: '# Jyotish Query\n\nWelcome.' })
  );
  await page.route('**/api/v1/version', route =>
    body ? route.fulfill({ json: body }) : route.fulfill({ status: 500, body: 'x' })
  );
  await page.addInitScript(() => localStorage.setItem('jyotish_hide_welcome', '1'));
  await page.goto('/');
}

const DOCKER = { version: '0.1.9', commit: 'abc1234', source: 'docker' };
const TEXT = 'Version 0.1.9 (build abc1234)';

test('Settings panel shows the version', async ({ page }) => {
  await setup(page, DOCKER);
  await page.locator('#gearBtn').click();
  await expect(page.locator('#stgVersion')).toHaveText(TEXT);
  await expect(page.locator('#stgVersion')).toBeVisible();
  if (SHOTS) await page.locator('#settingsPanel').screenshot({ path: `${SHOTS}/settings.png` });
});

test('Help > About shows the version', async ({ page }) => {
  await setup(page, DOCKER);
  await page.locator('button:text-is("Help ▾")').click();
  await page.locator('#helpMenu button:text-is("About")').click();
  await expect(page.locator('#aboutVersion')).toHaveText(TEXT);
  await expect(page.locator('#aboutVersion')).toBeVisible();
  if (SHOTS) await page.locator('#dlgAbout').screenshot({ path: `${SHOTS}/about.png` });
});

test('Help > Report Errors asks for the version', async ({ page }) => {
  await setup(page, DOCKER);
  await page.locator('button:text-is("Help ▾")').click();
  await page.locator('#helpMenu button:text-is("Report Errors")').click();
  await expect(page.locator('#reportErrorsVersion')).toHaveText('Please include this in your report: ' + TEXT);
  if (SHOTS) await page.locator('#dlgHelpReportErrors').screenshot({ path: `${SHOTS}/report.png` });
});

test('dev server build is marked', async ({ page }) => {
  await setup(page, { version: '0.1.8', commit: '74b31a3', source: 'dev' });
  await expect(page.locator('#stgVersion')).toHaveText('Version 0.1.8 (build 74b31a3) — dev server');
});

test('no version available: lines stay hidden', async ({ page }) => {
  await setup(page, null);
  await page.locator('#gearBtn').click();
  await page.waitForTimeout(300);
  await expect(page.locator('#stgVersion')).toBeHidden();
});
