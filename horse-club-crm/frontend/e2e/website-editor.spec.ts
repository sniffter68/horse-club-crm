import { test, expect, type Page } from './fixtures'
import { DEFAULT_SITE, SITE_BUILTIN_IMAGES } from '../../backend/src/website/site-definition'

async function setup(page:Page,role='ADMIN'){
  const initial=structuredClone(DEFAULT_SITE)
  let draft=structuredClone(initial),published=structuredClone(initial),revision=1,version=1
  const versions=[{version:1,content:structuredClone(initial),publishedAt:'2026-12-30T12:00:00Z'}]
  let saves=0,publishes=0,restores=0,conflict=false
  const catalog={horses:[{id:'horse-1',name:'Валдай',breed:'Орловская',role:'Занятия',imageUrl:null}],trainers:[{id:'trainer-1',name:'Тестовый инструктор',role:'Инструктор',imageUrl:null}],services:[{id:'service-1',name:'Выездка',title:'Выездка',price:2000,durationMinutes:45,imageUrl:null}]}
  await page.addInitScript(role=>{localStorage.setItem('horsecrm.access_token','cookie-session');localStorage.setItem('horsecrm.role',role);localStorage.setItem('horsecrm.email','website-test@example.com')},role)
  await page.route('**/api/demo/status',r=>r.fulfill({json:{enabled:false}}))
  await page.route('**/api/website',r=>r.fulfill({json:{draft:{revision,content:draft,updatedAt:'2026-12-30T12:00:00Z'},published:{version,content:published,publishedAt:'2026-12-30T12:00:00Z'},versions:[...versions].reverse().map(v=>({version:v.version,publishedAt:v.publishedAt})),media:SITE_BUILTIN_IMAGES.map(url=>({url,label:url.split('/').at(-1),builtin:true}))}}))
  await page.route('**/api/website/draft',async r=>{
    const body=r.request().postDataJSON();saves++
    if(conflict||body.revision!==revision)return r.fulfill({status:409,json:{message:'Черновик изменён в другой вкладке'}})
    draft=structuredClone(body.content);revision++;return r.fulfill({json:{revision,content:draft,updatedAt:'2026-12-30T12:00:00Z'}})
  })
  await page.route('**/api/website/publish',r=>{
    const body=r.request().postDataJSON();expect(body.revision).toBe(revision);publishes++
    published=structuredClone(draft);version++;revision++;versions.push({version,content:published,publishedAt:'2026-12-30T12:00:00Z'})
    return r.fulfill({json:{published:{version,content:published,publishedAt:'2026-12-30T12:00:00Z'},revision}})
  })
  await page.route('**/api/website/versions/*/restore',r=>{
    const old=Number(new URL(r.request().url()).pathname.split('/').at(-2));expect(r.request().postDataJSON().revision).toBe(revision);restores++
    draft=structuredClone(versions.find(v=>v.version===old)!.content);revision++
    return r.fulfill({json:{revision,content:draft,updatedAt:'2026-12-30T12:00:00Z'}})
  })
  await page.route('**/api/website/versions/*',r=>r.fulfill({json:versions.find(v=>v.version===Number(new URL(r.request().url()).pathname.split('/').at(-1)))}))
  await page.route('**/api/public/content',r=>r.fulfill({json:catalog}))
  await page.route('**/api/public/site',r=>r.fulfill({json:{version,content:published}}))
  return {state:()=>({draft,published,revision,version,saves,publishes,restores}),setConflict:()=>{conflict=true}}
}

for(const width of [1440,390])test(`website editor draft preview and protected blocks at ${width}px`,async({page},info)=>{
  const {state}=await setup(page)
  await page.setViewportSize({width,height:900})
  await page.emulateMedia({reducedMotion:'reduce'})
  await page.goto('/website')
  await expect(page.getByRole('heading',{name:'Управление сайтом'})).toBeVisible()
  await expect(page.getByRole('link',{name:'Открыть сайт ↗'})).toHaveAttribute('href','https://horseclub68.ru/')
  const frame=page.frameLocator('iframe[title="Предпросмотр сайта"]').first()
  await expect(frame.getByRole('heading',{level:1})).toHaveText(DEFAULT_SITE.values['hero.title'] as string)
  await expect(page.getByRole('switch',{name:'Показывать блок Контакты и запись'})).toHaveCount(0)
  await page.getByRole('textbox',{name:'Заголовок',exact:true}).fill('Первый визит в наш клуб')
  await expect(frame.getByRole('heading',{level:1})).toHaveText('Первый визит в наш клуб')
  expect(state().published.values['hero.title']).toBe(DEFAULT_SITE.values['hero.title'])
  await page.getByRole('switch',{name:'Показывать блок Отзывы'}).click()
  await expect(frame.locator('#reviews')).toHaveCount(0)
  await page.getByRole('button',{name:'Поднять блок FAQ',exact:true}).click()
  await expect(frame.locator('#faq')).toBeAttached()
  await page.getByRole('button',{name:'Выбрать фото',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'Выбрать изображение'})).toBeVisible()
  const pick=page.getByRole('dialog',{name:'Выбрать изображение'}).getByRole('button',{name:/first-meeting-fallback.jpg/})
  await pick.click()
  await expect(frame.locator('#hero img')).toHaveAttribute('src','/site-preview/images/first-meeting-fallback.jpg')
  await page.getByRole('button',{name:'Сохранить черновик',exact:true}).first().click()
  await expect(page.getByText('Черновик сохранён',{exact:true}).first()).toBeVisible()
  expect(state().saves).toBe(1);expect(state().draft.enabled.reviews).toBe(false);expect(state().published.enabled.reviews).toBe(true)
  expect(state().draft.order.indexOf('faq')).toBeLessThan(state().draft.order.indexOf('reviews'))
  await page.screenshot({path:info.outputPath('website-editor.png')})
  await page.getByRole('tab',{name:'SEO'}).click()
  await page.getByRole('textbox',{name:'Заголовок страницы (title)'}).fill('Новый SEO заголовок')
  await page.getByRole('button',{name:'Сохранить черновик',exact:true}).first().click()
  await expect(page.getByRole('button',{name:'Опубликовать изменения',exact:true})).toBeEnabled()
  await page.getByRole('button',{name:'Опубликовать изменения',exact:true}).click()
  await expect(page.getByRole('dialog',{name:'Опубликовать изменения на сайте?'})).toBeVisible()
  expect(state().publishes).toBe(0)
  await page.getByRole('dialog',{name:'Опубликовать изменения на сайте?'}).getByRole('button',{name:'Опубликовать',exact:true}).click()
  await expect(page.getByText(/Версия 2 опубликована/)).toBeVisible()
  expect(state().published.values['seo.title']).toBe('Новый SEO заголовок')
  await page.getByRole('tab',{name:'История версий'}).click()
  await page.screenshot({path:info.outputPath('website-versions.png')})
  await page.getByRole('button',{name:'Восстановить в черновик',exact:true}).click()
  await page.getByRole('dialog',{name:'Восстановить версию 1 в черновик?'}).getByRole('button',{name:'Восстановить',exact:true}).click()
  await expect(page.getByRole('textbox',{name:'Заголовок',exact:true})).toHaveValue(DEFAULT_SITE.values['hero.title'] as string)
  expect(state().restores).toBe(1);expect(state().published.values['hero.title']).toBe('Первый визит в наш клуб')
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
})
test('website editor prevents publishing unsaved changes and retains draft on conflict',async({page})=>{
  const {setConflict,state}=await setup(page)
  await page.goto('/website')
  await page.getByRole('textbox',{name:'Заголовок',exact:true}).fill('Несохранённый текст')
  await expect(page.getByRole('button',{name:'Опубликовать изменения'})).toBeDisabled()
  setConflict()
  await page.getByRole('button',{name:'Сохранить черновик',exact:true}).first().click()
  await expect(page.getByText('Черновик изменён в другой вкладке',{exact:true}).first()).toBeVisible()
  await expect(page.getByRole('textbox',{name:'Заголовок',exact:true})).toHaveValue('Несохранённый текст')
  expect(state().publishes).toBe(0)
})
test('website editor route and menu are restricted to administrator',async({page})=>{
  await setup(page,'MANAGER')
  await page.goto('/website')
  await expect(page.getByText('Управление сайтом доступно администратору')).toBeVisible()
  await expect(page.getByRole('link',{name:'Управление сайтом'})).toHaveCount(0)
})

test('website editor registers uploaded image and uses it in the true landing preview',async({page})=>{
  const {state}=await setup(page);
  const bytes=Buffer.from(await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=32;canvas.height=24;canvas.getContext('2d')!.fillRect(0,0,32,24);return canvas.toDataURL('image/png').split(',')[1]}),'base64');
  const url='/uploads/65ecf169-6c22-4e89-8baf-ddc3399da7ad.png';
  let uploads=0,registered=0,leads=0;
  await page.route('**/api/upload/image',r=>{uploads++;return r.fulfill({json:{url}})});
  await page.route('**/api/website/media',r=>{registered++;expect(r.request().postDataJSON().url).toBe(url);return r.fulfill({json:{url,label:'test.png'}})});
  await page.route('**/uploads/*',r=>r.fulfill({contentType:'image/png',body:bytes}));
  await page.route('**/api/leads',r=>{leads++;return r.fulfill({status:201,json:{success:true}})});
  await page.setViewportSize({width:1440,height:900});
  await page.goto('/website');
  await page.getByRole('button',{name:'Выбрать фото',exact:true}).click();
  await page.getByLabel('Загрузить изображение сайта').setInputFiles({name:'test.png',mimeType:'image/png',buffer:bytes});
  const frame=page.frameLocator('iframe[title="Предпросмотр сайта"]').first();
  await expect(frame.locator('#hero img')).toHaveAttribute('src',url);
  expect(uploads).toBe(1);expect(registered).toBe(1);
  await page.getByRole('button',{name:'Сохранить черновик',exact:true}).first().click();
  await expect(page.getByText('Черновик сохранён',{exact:true}).first()).toBeVisible();
  expect(state().draft.values['hero.photo']).toBe(url);
  await frame.locator('#booking-form form').evaluate(form=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
  await expect(frame.getByRole('alert')).toContainText('Предпросмотр: реальная заявка не отправляется');
  expect(leads).toBe(0);
});
