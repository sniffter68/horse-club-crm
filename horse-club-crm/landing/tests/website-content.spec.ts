import { expect, test } from '@playwright/test';
import { DEFAULT_SITE } from '../../backend/src/website/site-definition';

test('published CMS content controls the actual public page and SEO while retaining booking', async ({page})=>{
  const published=structuredClone(DEFAULT_SITE);
  published.values['hero.title']='Зимние занятия в клубе';
  published.values['seo.title']='Новый заголовок сайта';
  published.values['seo.description']='Новое описание сайта';
  published.enabled.about=false;
  published.enabled.reviews=false;
  published.order=['hero','faq',...published.order.filter(id=>!['hero','faq','contacts'].includes(id)),'contacts'];
  await page.route('**/api/public/site',r=>r.fulfill({json:{version:2,content:published}}));
  await page.route('**/api/public/content',r=>r.fulfill({json:{horses:[],trainers:[],services:[]}}));
  await page.goto('/');
  await expect(page.getByRole('heading',{level:1})).toHaveText('Зимние занятия в клубе');
  await expect(page).toHaveTitle('Новый заголовок сайта');
  await expect(page.locator('meta[name=description]')).toHaveAttribute('content','Новое описание сайта');
  await expect(page.locator('#about,#reviews,a[href="#about"],a[href="#reviews"]')).toHaveCount(0);
  expect(await page.locator('#hero').evaluate(el=>el.nextElementSibling?.id)).toBe('faq');
  await page.locator('#hero a[href="#booking"]').first().click();
  await expect(page.locator('#booking-heading')).toBeFocused();
  await expect(page.locator('#personal-data-consent')).not.toBeChecked();
  await expect(page.locator('#horses-trainers .club-carousel__slide > button')).toHaveCount(0);
});
