import { test, expect } from './fixtures'

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const names = ['Валдай','Амур','Альтаир','Ладога','Каштан','Рубин','Мята','Зефир','Эхо','Сапфир','Мелодия','Фея','Бархат','Веста','Север']
const horses = names.map((name,i) => ({
  id: id(i+100), name, breed: i === 6 || i === 7 ? 'Шетлендская' : 'Тракененская', coat: 'Гнедой',
  sex: 'GELDING', animalType: i === 6 || i === 7 ? 'PONY' : 'HORSE', ownerType: i === 0 ? 'private' : 'club',
  status: i === 1 || i === 7 || i === 13 ? 'rest' : i === 10 ? 'sick' : i === 11 ? 'quarantine' : 'active',
  healthStatus: i === 10 ? 'TREATMENT' : i === 11 ? 'QUARANTINE' : 'HEALTHY', isUnavailable: [1,7,10,11,13].includes(i),
  maxDailyMinutes: 240, minRestMinutes: 15, allowIndividual:true, allowGroup:true, allowWalk:true, allowSpecial:false,
  birthYear:2016, riderLevel:'Любитель', feedingNotes:'Завтрак: 1,5\nОбед: 1\nУжин: 1,5',
  bookings:[], healthLogs:[], boardingContracts:[],
}))
const client={id:id(400),name:'Анна Орлова',firstName:'Анна',lastName:'Орлова'}
const stall={id:id(401),number:'7',name:'Денник 7',building:{id:id(402),name:'Основная конюшня'}}
const contract={id:id(403),status:'ACTIVE',client,stall,monthlyRate:25000,payments:[],startsAt:'2026-01-01',endsAt:null}
const upcomingDate=new Date(Date.now()+24*3600000).toISOString().slice(0,10)
const startTime=upcomingDate+'T09:00:00Z',endTime=upcomingDate+'T09:45:00Z'
const secondStart=upcomingDate+'T12:00:00Z',secondEnd=upcomingDate+'T12:45:00Z'
const future=[{id:id(410),horseId:horses[0].id,horseName:'Валдай',client,startTime,endTime},{id:id(412),horseId:horses[0].id,horseName:'Валдай',client,startTime:secondStart,endTime:secondEnd}]
const detailed={...horses[0],owner:client,stall,currentBoardingContract:contract,boardingContracts:[contract],
  bookings: future.map(entry=>({id:entry.id,client,attendanceStatus:'PENDING',lesson:{id:entry.id,startTime:entry.startTime,endTime:entry.endTime,status:'SCHEDULED',service:{title:'Индивидуальная'},trainer:{name:'Ольга Соколова'}}}))}
const loads=horses.map((horse,i)=>({horseId:horse.id,horseName:horse.name,currentWorkloadMinutes:[90,60,135,45,180,120,30,45,225,0,0,0,90,30,60][i],
  maxDailyWorkloadMinutes:240,status:horse.isUnavailable?'UNAVAILABLE':'AVAILABLE'}))
test.beforeEach(async({page})=>{
  await page.addInitScript(()=>{localStorage.setItem('horsecrm.access_token','cookie-session');localStorage.setItem('horsecrm.role','ADMIN');localStorage.setItem('horsecrm.email','qa@example.com')})
  await page.route('**/api/horses?*', r=>r.fulfill({json:horses,headers:{'x-total-count':'15'}}))
  await page.route('**/api/horses/workload?*', r=>r.fulfill({json:loads}))
  await page.route(`**/api/horses/${horses[0].id}`,r=>r.fulfill({json:detailed}))
  await page.route('**/api/bookings/horse-issues?*',r=>r.fulfill({json:future,headers:{'x-total-count':'2'}}))
  await page.route('**/api/vet/events?*',r=>r.fulfill({json:{data:[{id:id(411),type:'shoeing',status:'scheduled',eventDate:new Date(Date.now()+14*24*3600000).toISOString(),horseId:horses[0].id,horse:horses[0]}],total:1}}))
  await page.route('**/api/boarding/expenses?*',r=>r.fulfill({json:{data:[],total:0}}))
})
for(const width of [1440,390,320]) test(`horse V2 overview at ${width}px`,async({page},testInfo)=>{
  await page.setViewportSize({width,height:width===1440?900:844})
  await page.goto('/horses')
  const grid=page.locator('.catalog-card-grid')
  await expect(grid.locator('.horse-catalog-card')).toHaveCount(15)
  const first=grid.locator('.horse-catalog-card').filter({has:page.getByRole('button',{name:'Валдай',exact:true})})
  await expect(first).toContainText('90 / 240 мин')
  await expect(first).toContainText('До лимита 150 мин')
  const rested=grid.locator('.horse-catalog-card').filter({has:page.getByRole('button',{name:'Амур',exact:true})})
  await expect(rested).not.toContainText('До лимита')
  const category=page.getByRole('group',{name:'Статус лошади'})
  await category.getByRole('button',{name:/Лечение \/ карантин/}).click()
  await expect(grid.locator('.horse-catalog-card')).toHaveCount(2)
  await category.getByRole('button',{name:/^Все/}).click()
  await expect(grid.locator('.horse-catalog-card')).toHaveCount(15)
  if(width===1440){
    const cards=await grid.locator('.horse-catalog-card').evaluateAll(nodes=>nodes.map(el=>el.getBoundingClientRect().bottom))
    expect(Math.max(...cards)).toBeLessThanOrEqual(900)
    await page.screenshot({path:testInfo.outputPath('horse-catalog.png'),animations:'disabled'})
  }
  await first.getByRole('button',{name:'Валдай',exact:true}).click()
  const card=page.getByRole('dialog',{name:'Карточка лошади',exact:true})
  await expect(card.getByRole('heading',{name:'Валдай',exact:true})).toBeVisible()
  await expect(card.locator('.horse-profile-summary')).toContainText('90 / 240 мин')
  await expect(card.getByRole('link',{name:'Анна Орлова'})).toHaveAttribute('href','/clients?clientId='+client.id)
  await expect(card.getByRole('link',{name:/Денник 7/})).toHaveAttribute('href','/stable?stallId='+stall.id)
  await expect(card.getByRole('region',{name:'Здоровье и ковка'})).toContainText('Ковка')
  await expect(card.getByRole('region',{name:'Предстоящие занятия'})).toContainText('Анна Орлова')
  await expect(card.getByRole('region',{name:'Предстоящие занятия'})).toContainText('Индивидуальная')
  expect(await card.evaluate(node=>node.scrollWidth-node.clientWidth)).toBeLessThanOrEqual(1)
  if(width!==320) await page.screenshot({path:testInfo.outputPath('horse-card.png'),animations:'disabled'})
  await card.getByRole('tab',{name:'Обзор',exact:true}).focus()
  await page.keyboard.press('ArrowRight')
  await expect(card.getByRole('tab',{name:'Занятия',exact:true})).toHaveAttribute('aria-selected','true')
  await expect(card.getByRole('heading',{name:'Предстоящие занятия и расписание'})).toBeVisible()
  await card.getByRole('tab',{name:'Кормление',exact:true}).click()
  await expect(card.getByRole('region',{name:'Режим кормления'})).toContainText('1,5')
  await card.getByRole('button',{name:'Закрыть',exact:true}).click()
  await expect(card).toBeHidden()
})

test('horse V2 workload failure does not display invented zero',async({page})=>{
  let failed=true
  await page.route('**/api/horses/workload?*',r=>failed?r.fulfill({status:503,json:{message:'Ошибка'}}):r.fulfill({json:loads}))
  await page.goto('/horses')
  await expect(page.getByText('Не удалось загрузить нагрузку',{exact:true})).toBeVisible()
  const first=page.locator('.horse-catalog-card').filter({has:page.getByRole('button',{name:'Валдай',exact:true})})
  await expect(first).toContainText('Нет данных')
  await expect(first).not.toContainText('0 / 240 мин')
  failed=false
  await page.getByRole('button',{name:'Повторить',exact:true}).click()
  await expect(first).toContainText('90 / 240 мин')
})


test('horse V2 selected date refreshes workload and type filter uses visible records',async({page})=>{
  const requested:string[]=[]
  await page.route('**/api/horses/workload?*',r=>{
    requested.push(new URL(r.request().url()).searchParams.get('date') || '')
    const first = requested.at(-1) === '2030-01-15' ? 45 : 90
    return r.fulfill({json:loads.map((row,i)=>i===0?{...row,currentWorkloadMinutes:first}:row)})
  })
  await page.goto('/horses')
  const first=page.locator('.horse-catalog-card').filter({has:page.getByRole('button',{name:'Валдай',exact:true})})
  await expect(first).toContainText('90 / 240 мин')
  const date=page.getByRole('textbox',{name:'Дата нагрузки',exact:true})
  await date.fill('15.01.2030')
  await date.press('Enter')
  await expect.poll(()=>requested).toContain('2030-01-15')
  await expect(first).toContainText('45 / 240 мин')
  await page.getByRole('combobox',{name:'Тип животного'}).click()
  await page.locator('.ant-select-dropdown:visible').getByText('Пони',{exact:true}).click()
  await expect(page.locator('.horse-catalog-card')).toHaveCount(2)
  await page.getByRole('button',{name:'Таблица',exact:true}).click()
  await expect(page.getByRole('button',{name:'Мята',exact:true})).toBeVisible()
  await expect(page.getByRole('button',{name:'Валдай',exact:true})).toHaveCount(0)
  await page.getByRole('button',{name:'Карточки',exact:true}).click()
  await expect(page.locator('.horse-catalog-card')).toHaveCount(2)
})

test('horse V2 does not fetch schedule workload for stable worker',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('horsecrm.role','STABLE_WORKER'))
  let requests=0
  await page.route('**/api/horses/workload?*',r=>{requests++;return r.fulfill({json:loads})})
  await page.goto('/horses')
  await expect(page.getByRole('button',{name:'Валдай',exact:true})).toBeVisible()
  expect(requests).toBe(0)
  await expect(page.getByRole('textbox',{name:'Дата нагрузки'})).toHaveCount(0)
})
