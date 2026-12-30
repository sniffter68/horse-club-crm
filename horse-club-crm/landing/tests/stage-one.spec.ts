import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

for (const width of [375, 390, 768, 1023, 1024, 1025, 1280, 1440, 1920]) {
  test(`hero text and photo stay separate at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 1280 ? 800 : 1080 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/api/public/content', route => route.fulfill({ json: { horses: Array.from({length:3},(_,i)=>({id:'test-horse-'+i,name:'Тестовая лошадь '+(i+1),breed:'Орловская',role:'Для начинающих',imageUrl:null})), trainers:[{id:'test-trainer',name:'Тестовый инструктор',role:'Инструктор',imageUrl:null}], services:[] } }));
    await page.goto('/');
    const heading = page.locator('#hero-heading');
    await expect(heading).toHaveText('Ваш первый шаг к лошадям — без страха и суеты');
    const text = (await heading.boundingBox())!;
    const rider = (await page.locator('#hero img').boundingBox())!;
    expect(text.x + text.width <= rider.x || text.y + text.height <= rider.y).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const cta = page.locator('#hero').getByRole('link', { name: 'Попробовать первое занятие', exact: true });
    if (width < 1024) expect(text.y + text.height).toBeLessThanOrEqual(rider.y);
    if (width === 1280) await expect(cta).toBeInViewport();
    await cta.focus();
    await expect(cta).toHaveCSS('outline-style', 'solid');
    await page.screenshot({ path: test.info().outputPath(`hero-${width}.png`) });
  });
}

test('hero photo stays still and recovers to a local family image', async ({ page }) => {
  await page.route('**/api/public/content', route => route.fulfill({ json: { horses: Array.from({length:3},(_,i)=>({id:'test-horse-'+i,name:'Тестовая лошадь '+(i+1),breed:'Орловская',role:'Для начинающих',imageUrl:null})), trainers:[{id:'test-trainer',name:'Тестовый инструктор',role:'Инструктор',imageUrl:null}], services:[] } }));
  await page.route('**/images/first-meeting.jpg', route => route.abort());
  await page.goto('/');
  const photo = page.locator('.landing-hero__photo');
  await expect(photo).toHaveAttribute('src', '/images/first-meeting-fallback.jpg');
  await expect.poll(() => photo.evaluate((element: HTMLImageElement) => element.naturalWidth)).toBeGreaterThan(0);
  await expect(photo).toHaveCSS('animation-name', 'none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(photo).toHaveCSS('animation-name', 'none');
  await expect(page.locator('#hero button')).toHaveCount(0);
});

test('landing text meets AA contrast after reveals and in the booking form', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('**/api/public/content', route => route.fulfill({ json: { horses: Array.from({length:3},(_,i)=>({id:'test-horse-'+i,name:'Тестовая лошадь '+(i+1),breed:'Орловская',role:'Для начинающих',imageUrl:null})), trainers:[{id:'test-trainer',name:'Тестовый инструктор',role:'Инструктор',imageUrl:null}], services:[] } }));
  await page.goto('/');
  for (const id of ['services', 'horses-trainers', 'about', 'first-lesson', 'gift-certificates', 'contacts']) {
    await page.locator(`#${id}`).scrollIntoViewIfNeeded();
  }
  const results = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
  expect(results.violations.map(({ id, nodes }) => ({ id, nodes: nodes.map(node => ({ target: node.target, summary: node.failureSummary })) }))).toEqual([]);
  expect(await page.locator('p, label').evaluateAll(elements => elements.filter(el => {
    const style = getComputedStyle(el);
    return el.getClientRects().length > 0 && Number.parseFloat(style.fontSize) < 14;
  }).map(el => el.textContent))).toEqual([]);
  await page.locator('#horses-trainers .club-carousel__slide > button').first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect((await new AxeBuilder({ page }).withRules(['color-contrast']).analyze()).violations).toEqual([]);
  await page.keyboard.press('Escape');
});
