const { test, expect } = require('@playwright/test');

// Chart Library search, ranked + folded (2026-12-10, end-user report from a
// 4,000-chart library: a mundane chart NAMED "Pakistan" was "not found"
// because ~3,000 other charts have Pakistan in their location and the old
// unranked results listed it around row 2,000). Which charts match is
// unchanged (every word somewhere in name/date/time/location); the ORDER is:
//   0 name starts with the query, 1 every word starts a name word,
//   2 every word inside the name, 3-5 some words only in date/time/location
//   (3: another word starts a name word, 4: another word inside the name,
//   5: neither), alphabetical by name within each rank.
// Both sides are folded: case, accents, punctuation/extra spaces, zero-width
// characters, Arabic/Urdu look-alike letters. Made-up data only.

const PK = { lat: '24.86', lon: '67.01', tz: 5 };
const CHARTS = [
  // Many charts merely BORN in Pakistan, named alphabetically before it.
  { name: 'Abbas',          date: '1980-01-01', time: '10:00:00', ...PK, locationName: 'Karachi, Sindh, Pakistan' },
  { name: 'Bilal',          date: '1981-02-02', time: '11:00:00', ...PK, locationName: 'Multan, Punjab, Pakistan' },
  { name: 'Farah',          date: '1982-03-03', time: '12:00:00', ...PK, locationName: 'Karachi, Sindh, Pakistan' },
  { name: 'Natalie Khanum', date: '1983-04-04', time: '13:00:00', ...PK, locationName: 'Lahore, Punjab, Pakistan' },
  { name: 'Ali Khan',       date: '1984-05-05', time: '14:00:00', ...PK, locationName: 'Lahore, Punjab, Pakistan' },
  { name: 'Pakeza',         date: '1992-09-03', time: '15:00:00', ...PK, locationName: 'Multan, Punjab, Pakistan' },
  { name: 'Khalid M. Ali',  date: '1970-05-06', time: '16:00:00', lat: '25.20', lon: '55.27', tz: 4, locationName: 'Dubai, UAE' },
  { name: 'José Ramírez',   date: '1999-09-09', time: '09:09:00', lat: '19.43', lon: '-99.13', tz: -6, locationName: 'Mexico City, Mexico' },
  { name: 'علي رضا',         date: '1975-01-01', time: '08:00:00', ...PK, locationName: 'Karachi, Sindh, Pakistan' },
  { name: 'Sara​Noor', date: '2001-01-01', time: '01:00:00', ...PK, locationName: 'Lahore, Punjab, Pakistan' },
  // The mundane chart, stored LAST (storage order is no help).
  { name: 'Pakistan ',      date: '1947-08-14', time: '00:00:00', ...PK, locationName: 'Karachi, Sindh, Pakistan' },
];

test.beforeEach(async ({ page }) => {
  await page.route('**/static/Open.md**', route =>
    route.fulfill({ body: '# Jyotish Query\n\nWelcome.' })
  );
  await page.addInitScript((charts) => {
    localStorage.setItem('jyotish_hide_welcome', '1');
    localStorage.setItem('jyotish_atlas', JSON.stringify({ Home: { lat: '47.0000', lon: '-122.0000', tz: -8 } }));
    localStorage.setItem('jyotish_charts', JSON.stringify(charts));
  }, CHARTS);
  await page.goto('/');
  await page.locator('#chartsBtn').click();
  await page.locator('#chartsMenu button:has-text("Charts")').click();
  await expect(page.locator('#dlgOpen')).toBeVisible();
});

async function search(page, q) {
  await page.fill('#chartSearchBox', q);
  await page.locator('#dlgOpen button:text-is("Search")').click();
}

// Names in on-screen order (NOT sorted: order is what's under test).
async function shownNames(page) {
  return (await page.locator('#chartListWrap tr.data-row td:first-child').allTextContents()).map(s => s.trim());
}

test('a chart NAMED Pakistan comes first, ahead of charts born in Pakistan', async ({ page }) => {
  await search(page, 'Pakistan');
  const names = await shownNames(page);
  expect(names[0]).toBe('Pakistan');
  // Still every chart with Pakistan anywhere (count unchanged by ranking)...
  expect(names).toHaveLength(9);
  await expect(page.locator('#chartSearchStatus')).toHaveText('9 charts match.');
  // ...the location-only ones after it, alphabetical.
  expect(names.slice(1, 4)).toEqual(['Abbas', 'Ali Khan', 'Bilal']);
});

test('first letters of a name: "Pak" lists names starting Pak first', async ({ page }) => {
  await search(page, 'Pak');
  expect((await shownNames(page)).slice(0, 2)).toEqual(['Pakeza', 'Pakistan']);
});

test('name word + place word: "pakistan karachi" puts the named chart first', async ({ page }) => {
  await search(page, 'pakistan karachi');
  const names = await shownNames(page);
  expect(names[0]).toBe('Pakistan');
  expect(names.slice(1)).toEqual(['Abbas', 'Farah', 'علي رضا']);
});

test('whole words of the name rank above words merely inside the name', async ({ page }) => {
  // "Ali Khan": both words start name words (rank 1). "Natalie Khanum":
  // "ali" only inside "natalie" (rank 2). "Khalid M. Ali" also rank 1.
  await search(page, 'khan ali');
  expect(await shownNames(page)).toEqual(['Ali Khan', 'Natalie Khanum']);
  await search(page, 'ali');
  expect(await shownNames(page)).toEqual(['Ali Khan', 'Khalid M. Ali', 'Natalie Khanum']);
});

test('punctuation, accents, extra spaces and case are ignored', async ({ page }) => {
  await search(page, 'm ali'); // "M." becomes the word "m"; Natalie Khanum also has m + ali
  expect(await shownNames(page)).toEqual(['Khalid M. Ali', 'Natalie Khanum']);
  for (const q of ['khalid m.ali', '  KHALID   m  ']) {
    await search(page, q);
    expect(await shownNames(page)).toEqual(['Khalid M. Ali']);
  }
  await search(page, 'jose rami');
  expect(await shownNames(page)).toEqual(['José Ramírez']);
});

test('Urdu yeh typed on a phone finds the Arabic yeh stored in the name', async ({ page }) => {
  await search(page, 'علی'); // U+06CC; the stored name has U+064A
  expect(await shownNames(page)).toEqual(['علي رضا']);
});

test('invisible zero-width characters in a name do not block a match', async ({ page }) => {
  await search(page, 'saranoor');
  expect(await shownNames(page)).toEqual(['Sara\u200bNoor']);
});

test('search box turns off phone autocorrect / autocapitalize / spellcheck', async ({ page }) => {
  const box = page.locator('#chartSearchBox');
  await expect(box).toHaveAttribute('autocorrect', 'off');
  await expect(box).toHaveAttribute('autocapitalize', 'off');
  await expect(box).toHaveAttribute('spellcheck', 'false');
  await expect(box).toHaveAttribute('autocomplete', 'off');
});
