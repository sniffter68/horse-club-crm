import { test, expect } from './fixtures'
import { workspaceSummary } from './workspaceSummary'
const id=(n:number)=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const trainers=['Мария Иванова','Ольга Соколова','Анна Волкова'].map((name,i)=>({id:id(i+1),name,fullName:name,isActive:true,maxParallelLessons:2}))
const horses=['Луна','Каштан','Ветер','Гранат'].map((name,i)=>({id:id(i+10),name,status:'active',isUnavailable:false,maxDailyWorkloadMinutes:180,requiredRestMinutes:15,maxRiderWeight:90}))
const arenas=['Большой манеж','Малый манеж'].map((name,i)=>({id:id(i+20),name,isActive:true,isUnavailable:false,maxRidersCapacity:8}))
const service={id:id(30),name:'Индивидуальная тренировка',title:'Индивидуальная тренировка',price:2000,durationMinutes:60,maxCapacity:1,allowMembership:true}
const seed=[
  ['Галина Родина',0,0,0,'09:00','10:00','PAID'],['Татьяна Сова',1,1,0,'09:30','10:30','PARTIALLY_PAID'],
  ['Маша Ершова',2,2,1,'10:00','11:00','PAID'],['Анна Белова',0,2,1,'11:00','12:30','UNPAID'],
  ['Игорь Белов',1,0,1,'11:30','12:30','UNPAID'],['Оксана Громова',2,1,0,'12:30','14:00','PAID'],
  ['Полина Котова',1,3,0,'14:00','15:00','PAID'],['Денис Ковалёв',0,3,0,'14:30','15:30','PAID'],
  ['Кирилл Белый',2,0,1,'15:00','16:00','PAID'],
] as const
const clients=seed.map((r,i)=>({id:id(40+i),name:r[0],firstName:r[0].split(' ')[0],lastName:r[0].split(' ')[1],weightKg:60,memberships:[]}))
const lessons=seed.map((r,i)=>({id:id(60+i),startTime:`2026-12-27T${r[4]}:00+03:00`,endTime:`2026-12-27T${r[5]}:00+03:00`,status:'SCHEDULED',
  trainer:trainers[r[1]],arena:arenas[r[3]],service,cost:2000,paymentStatus:r[6],prepaymentAmount:r[6]==='PARTIALLY_PAID'?500:0,finalPaymentAmount:r[6]==='PAID'?2000:0,
  bookings:[{id:id(80+i),client:clients[i],horse:horses[r[2]],membership:null,isPaid:r[6]==='PAID',costAmount:2000,prepaymentAmount:r[6]==='PARTIALLY_PAID'?500:0,finalPaymentAmount:r[6]==='PAID'?2000:0}],
}))
const weekLessons = [...lessons, ...Array.from({ length: 6 }, (_, index) =>
  lessons.slice(index % 3, index % 3 + 3).map((lesson, offset) => ({
    ...lesson, id: id(100 + index * 3 + offset),
    startTime: lesson.startTime.replace('2026-12-27', `2026-12-${21 + index}`),
    endTime: lesson.endTime.replace('2026-12-27', `2026-12-${21 + index}`),
    bookings: lesson.bookings.map(booking => ({ ...booking, id: id(130 + index * 3 + offset) })),
  }))).flat()]
const workload=horses.map(h=>({horseId:h.id,horseName:h.name,currentWorkloadMinutes:90,maxDailyWorkloadMinutes:180,status:'AVAILABLE'}))
test.beforeEach(async({page})=>{
  await page.clock.setFixedTime(new Date('2026-12-27T05:30:00Z'))
  await page.addInitScript(()=>{localStorage.setItem('horsecrm.access_token','cookie-session');localStorage.setItem('horsecrm.role','ADMIN');localStorage.setItem('horsecrm.email','qa@example.com');localStorage.removeItem('horsecrm.sidebar-collapsed')})
  await page.route('**/api/settings/club-schedule',r=>r.fulfill({json:{openTime:'09:00',closeTime:'18:00',daysOfWeekOff:[]}}))
  for(const [name,rows] of Object.entries({trainers,horses,arenas,clients,services:[service]})) await page.route(`**/api/${name}?*`,r=>r.fulfill({json:rows,headers:{'x-total-count':String(rows.length)}}))
  await page.route('**/api/lessons?*', r => {
    const query = new URL(r.request().url()).searchParams
    const from = query.get('from'), to = query.get('to')
    return r.fulfill({json: weekLessons.filter(l => (!from || +new Date(l.endTime) > +new Date(from)) && (!to || +new Date(l.startTime) < +new Date(to)))})
  })
  await page.route('**/api/bookings?*',r=>r.fulfill({json:[],headers:{'x-total-count':'0'}}))
  await page.route('**/api/bookings/horse-issues?*',r=>r.fulfill({json:[],headers:{'x-total-count':'0'}}))
  await page.route('**/api/horses/workload?*',r=>r.fulfill({json:workload}))
  await page.route('**/api/bookings/availability?*',r=>r.fulfill({json:{horseWorkloads:workload,arenaOccupancy:[]}}))
  await page.route('**/api/cashbox/summary',r=>r.fulfill({json:{mainBalance:125000,boardingBalance:32500,mainOperationsCount:0,boardingOperationsCount:0}}))
})
test('three schedule views and compact lesson detail at desktop and mobile',async({page})=>{
  await page.setViewportSize({width:1440,height:900})
  await page.goto('/schedule')
  await expect(page.getByRole('button',{name:'Записать на тренировку',exact:true})).toBeEnabled()
  const views=page.getByRole('group',{name:'Вид расписания'})
  await expect(views.getByRole('button')).toHaveCount(3)
  await views.getByRole('button',{name:'День по тренерам',exact:true}).click()
  await expect(page.locator('.resource-booking')).toHaveCount(9)
  const windowsButton = page.getByRole('button',{name:/Ближайшие окна/}).filter({visible:true})
  await windowsButton.click()
  await expect(page.getByRole('complementary',{name:'Ближайшие окна и сводка дня'})).toBeVisible()
  await expect(page.locator('.schedule-window-row')).toHaveCount(3)
  await windowsButton.click()
  await page.screenshot({path:'test-results/schedule-v2-trainers-1440.png',animations:'disabled'})
  await views.getByRole('button',{name:'День',exact:true}).click()
  await expect(page.locator('.fc-timeGridDay-view')).toBeVisible()
  await expect(page.locator('.fc-event')).toHaveCount(9)
  await page.screenshot({path:'test-results/schedule-v2-day-1440.png',animations:'disabled'})
  await page.locator('.fc-event').filter({hasText:'Татьяна Сова'}).first().click()
  const detail=page.getByRole('dialog',{name:'Карточка занятия',exact:true})
  await expect(detail).toBeVisible()
  await expect(detail.getByRole('button',{name:'Провести занятие'})).toBeVisible()
  await expect(detail.getByRole('button',{name:'Перенести'})).toBeVisible()
  await expect(detail.getByRole('button',{name:'Отменить'})).toBeVisible()
  await expect(detail.getByText('К доплате',{exact:true})).toBeVisible()
  await page.screenshot({path:'test-results/schedule-v2-detail-1440.png',animations:'disabled'})
  await detail.getByRole('button',{name:'Закрыть шторку'}).click()
  await views.getByRole('button',{name:'Неделя',exact:true}).click()
  await expect(page.locator('.fc-timeGridWeek-view')).toBeVisible()
  await expect.poll(() => page.locator('.fc-event [data-schedule-entry-count]').evaluateAll(nodes => nodes.reduce((sum,node)=>sum+Number(node.getAttribute('data-schedule-entry-count')),0))).toBe(27)
  await expect(page.locator('.fc-col-header-cell')).toHaveCount(7)
  await page.screenshot({path:'test-results/schedule-v2-week-1440.png',animations:'disabled'})
  await page.setViewportSize({width:390,height:844})
  await views.getByRole('button',{name:'День по тренерам',exact:true}).click()
  await expect(page.getByRole('group',{name:'Тренер расписания'})).toBeVisible()
  await page.getByRole('group',{name:'Тренер расписания'}).getByRole('button',{name:'Мария',exact:true}).click()
  await expect(page.locator('.mobile-agenda-card').first()).toBeVisible()
  await page.screenshot({path:'test-results/schedule-v2-mobile-390.png',animations:'disabled'})
  await page.locator('.mobile-agenda-card').filter({hasText:'Галина Родина'}).first().click()
  await expect(detail).toBeVisible()
  await expect(detail.getByRole('button',{name:'Провести занятие'})).toBeVisible()
  await page.screenshot({path:'test-results/schedule-v2-detail-390.png',animations:'disabled'})
  await page.setViewportSize({width:320,height:780})
  await expect(detail.getByRole('button',{name:'Отменить'})).toBeVisible()
  await page.screenshot({path:'test-results/schedule-v2-detail-320.png',animations:'disabled'})
})


for (const [width, seasonal] of [[1024,false],[1440,false],[1920,false],[1024,true],[1440,true]] as const) test(`${seasonal ? "new year theme" : "desktop"} sidebar is stable across dashboard, cash, schedule and catalog at ${width}px`, async ({ page }, info) => {
  if(seasonal) await page.addInitScript(()=>localStorage.setItem("horsecrm.new_year_theme","true"))
  await page.setViewportSize({ width, height: 900 })
  await page.route('**/api/finance/summary?*', route => route.fulfill({ json: {
    cashboxes: { mainBalance: '4000', boardingBalance: '2000' }, balanceTotal: '6000',
    totalCash: '6000', totalCard: '0', totalRevenue: '3000', totalExpenses: '0', operations: [],
  } }))
  await page.route('**/api/payments/shifts/current', route => route.fulfill({ json: null }))
  await page.route('**/api/workspace/admin-summary', route => route.fulfill({ json: workspaceSummary() }))
  await page.route('https://api.open-meteo.com/**', route => route.fulfill({ json: {} }))
  await page.goto('/clients')
  const sidebar = page.locator('.crm-sidebar')
  const check = async (targetWidth = 215) => {
    if(seasonal) await expect(page.locator("html")).toHaveAttribute("data-seasonal","new-year")
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true)
    await expect(sidebar).toHaveCSS('width', `${targetWidth}px`)
    await expect(sidebar.locator('.ant-layout-sider-trigger')).toHaveCSS('width', `${targetWidth}px`)
    expect(await sidebar.evaluate(el => Math.round(el.getBoundingClientRect().width))).toBe(targetWidth)
    if (targetWidth !== 215) return
    const layout = await sidebar.evaluate(el => {
      const byText = Array.from(el.querySelectorAll('.ant-menu-inline:not(.ant-menu-sub) > .ant-menu-submenu > .ant-menu-submenu-title > .ant-menu-title-content, .sidebar-brand__text'))
      return byText.map(label => {
        const range = document.createRange(); range.selectNodeContents(label)
        const box = label.getBoundingClientRect()
        const text = range.getBoundingClientRect()
        return { label: label.textContent, fits: text.width <= box.width + 1, lines: range.getClientRects().length }
      })
    })
    expect(layout.length).toBeGreaterThan(4)
    for (const label of layout) expect(label, label.label ?? '').toMatchObject({ fits: true, lines: 1 })
  }
  await check()
  await sidebar.locator('.sidebar-brand').click()
  await expect(page.locator('.workspace-kpis .ant-statistic')).toHaveCount(4)
  await check()
  await page.locator('.cashbox-header-link').first().click()
  await expect(page).toHaveURL(/\/cash-desk\?period=month&cashboxDetail=MAIN/)
  await expect(page.getByRole('dialog', { name: 'Касса клуба', exact: true })).toBeVisible()
  await check()
  await page.getByRole('dialog', { name: 'Касса клуба', exact: true }).getByRole('button', { name: 'Закрыть', exact: true }).click()
  await sidebar.getByRole('menuitem', { name: 'Занятия', exact: true }).click()
  await sidebar.getByRole('link', { name: 'Расписание', exact: true }).click()
  await expect(page).toHaveURL(/\/schedule$/)
  await expect(page.locator('.schedule-v2-page')).toBeVisible()
  await check()
  await page.screenshot({path: info.outputPath('sidebar-schedule.png'), animations: 'disabled'})
  await sidebar.locator('.ant-layout-sider-trigger').click()
  await check(80)
  await page.locator('.cashbox-header-link').first().click()
  await expect(page).toHaveURL(/\/cash-desk\?period=month&cashboxDetail=MAIN/)
  await check(80)
  await page.getByRole('dialog', { name: 'Касса клуба', exact: true }).getByRole('button', { name: 'Закрыть', exact: true }).click()
  await sidebar.locator('.ant-layout-sider-trigger').click()
  await check()
  if (seasonal) {
    await page.setViewportSize({width,height:600})
    await expect(page.locator('.new-year-sidebar-art')).toBeHidden()
    await sidebar.getByRole('menuitem',{name:'Администрирование',exact:true}).click()
    await sidebar.getByRole('link',{name:'Настройки',exact:true}).click()
    await expect(page).toHaveURL(/\/settings$/)
  }
})

test('short simultaneous bookings have readable cards, precise density and individual group actions', async ({page},info) => {
  await page.setViewportSize({width:1440,height:900})
  const rows = lessons.slice(0,3).map((lesson,index)=>({...lesson,trainer:trainers[index],
    startTime:'2026-12-27T11:00:00+03:00',endTime:'2026-12-27T11:30:00+03:00'}))
  await page.route('**/api/lessons?*',r=>r.fulfill({json:rows}))
  await page.goto('/schedule')
  const views=page.getByRole('group',{name:'Вид расписания'})
  const density=page.getByRole('group',{name:'Плотность расписания'})
  await expect(density.getByRole('button',{name:'Компактно',exact:true})).toHaveAttribute('aria-pressed','true')
  const overlap=page.locator('.schedule-overlap-block')
  await expect(overlap).toHaveCount(1)
  await expect(overlap).toHaveAttribute('data-schedule-entry-count','3')
  expect((await overlap.boundingBox())!.width).toBeGreaterThan(110)
  await page.locator('.fc-event').first().focus()
  await page.keyboard.press('Enter')
  const group=page.getByRole('dialog',{name:'11:00–11:30 · 3 занятия'})
  await expect(group.locator('.schedule-group-choice')).toHaveCount(3)
  await expect(group).toBeVisible()
  await expect.poll(()=>group.evaluate(el=>Number(getComputedStyle(el.closest('.ant-popover') ?? el).opacity))).toBe(1)
  await page.screenshot({path:info.outputPath('week-group.png')})
  await group.getByRole('button',{name:/Татьяна Сова/}).click()
  const detail=page.getByRole('dialog',{name:'Карточка занятия',exact:true})
  await expect(detail).toContainText('Татьяна Сова')
  await expect(detail).not.toContainText('Галина Родина')
  await detail.getByRole('button',{name:'Закрыть шторку'}).click()
  await views.getByRole('button',{name:'День',exact:true}).click()
  await expect(density.getByRole('button',{name:'Подробно',exact:true})).toHaveAttribute('aria-pressed','true')
  const cards=page.locator('.fc-event')
  await expect(cards).toHaveCount(3)
  const detailed=(await cards.first().boundingBox())!
  expect(detailed.width).toBeGreaterThanOrEqual(220)
  expect(detailed.height).toBeGreaterThanOrEqual(39)
  for(const card of await cards.all()){
    const name=card.locator('.schedule-event-rider-name')
    await expect(name).toBeVisible()
    expect(await name.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true)
  }
  await page.screenshot({path:info.outputPath('day-details.png'),animations:'disabled'})
  await density.getByRole('button',{name:'Компактно',exact:true}).click()
  await expect.poll(async()=> (await cards.first().boundingBox())!.height).toBeLessThan(detailed.height-8)
  await density.getByRole('button',{name:'Подробно',exact:true}).click()
  await views.getByRole('button',{name:'День по тренерам',exact:true}).click()
  await expect(page.locator('.resource-booking')).toHaveCount(3)
  for(const lane of await page.locator('.resource-column--trainers').all()) expect((await lane.boundingBox())!.width).toBeGreaterThanOrEqual(260)
  await expect(page.locator('.resource-booking').first()).toBeVisible()
  await page.screenshot({path:info.outputPath('trainer-details.png'),animations:'disabled'})
  await density.getByRole('button',{name:'Компактно',exact:true}).click()
  expect((await page.locator('.resource-booking').first().boundingBox())!.height).toBeLessThan(detailed.height-8)
})

test('schedule V3 reference proof with realistic mock week',async({page},info)=>{
  await page.setViewportSize({width:1440,height:900})
  await page.emulateMedia({reducedMotion:'reduce'})
  const times=[['09:00','09:45'],['09:30','10:30'],['10:00','10:45'],['11:00','11:30'],['11:00','11:30'],['11:00','11:30'],['12:00','13:00'],['12:00','12:45'],['13:15','14:00']]
  const rows=lessons.map((lesson,index)=>({...lesson,trainer:trainers[index%3],startTime:`2026-12-27T${times[index][0]}:00+03:00`,endTime:`2026-12-27T${times[index][1]}:00+03:00`}))
  const populated=[...rows,...weekLessons.filter(lesson=>!lesson.startTime.startsWith('2026-12-27'))]
  await page.route('**/api/lessons?*',r=>{
    const params=new URL(r.request().url()).searchParams,from=params.get('from'),to=params.get('to')
    return r.fulfill({json:populated.filter(l=>(!from||+new Date(l.endTime)>+new Date(from))&&(!to||+new Date(l.startTime)<+new Date(to)))})
  })
  await page.route('**/api/demo/status',r=>r.fulfill({json:{isDemo:false}}))
  await page.route('**/api/cashbox/summary',r=>r.fulfill({json:{balanceCash:'80000',balanceCard:'30000',balanceBankAccount:'15000',monthlyActivity:{main:{net:'125000',operationsCount:50},boarding:{net:'32500',operationsCount:8}}}}))
  await page.goto('/schedule')
  await expect(page.locator('.fc-timeGridWeek-view')).toBeVisible()
  // FullCalendar events are keyboard accessible; use the exact labelled grouped event.
  const target=page.locator('.fc-event[aria-label="11:00–11:30 · 3 занятия"]')
  await expect(target).toHaveCount(1)
  await target.click()
  const group=page.getByRole('dialog',{name:'11:00–11:30 · 3 занятия'})
  await expect(group).toBeVisible()
  await expect.poll(()=>group.evaluate(el=>Number(getComputedStyle(el.closest('.ant-popover') ?? el).opacity))).toBe(1)
  await page.screenshot({path:info.outputPath('01_week.png')})
  await group.getByRole('button',{name:'Закрыть список занятий'}).click()
  const views=page.getByRole('group',{name:'Вид расписания'})
  await views.getByRole('button',{name:'День',exact:true}).click()
  await expect(page.locator('.fc-event')).toHaveCount(9)
  await expect(page.locator('.fc-timeGridDay-view .fc-col-header-cell-cushion')).toHaveText(/^вс, 27$/i)
  await expect(page.locator('.fc-event .schedule-event-rider-name').first()).toBeVisible()
  await page.screenshot({path:info.outputPath('02_day.png'),animations:'disabled'})
  await views.getByRole('button',{name:'День по тренерам',exact:true}).click()
  await expect(page.locator('.resource-booking')).toHaveCount(9)
  await page.screenshot({path:info.outputPath('03_trainers.png'),animations:'disabled'})
})

test('mobile week grouped bookings stay inside viewport and open the correct detail',async({page})=>{
  await page.setViewportSize({width:390,height:844})
  await page.emulateMedia({reducedMotion:'reduce'})
  const rows=lessons.slice(0,3).map((lesson,index)=>({...lesson,trainer:trainers[index],
    startTime:'2026-12-27T11:00:00+03:00',endTime:'2026-12-27T11:30:00+03:00'}))
  await page.route('**/api/lessons?*',r=>r.fulfill({json:rows}))
  await page.goto('/schedule')
  await page.getByRole('group',{name:'Вид расписания'}).getByRole('button',{name:'Неделя',exact:true}).click()
  await page.locator('.schedule-overlap-block').click()
  const group=page.getByRole('dialog',{name:'11:00–11:30 · 3 занятия'})
  await expect(group).toBeVisible()
  await expect.poll(async()=>{ const box=await group.boundingBox(); return Boolean(box && box.x>=-1 && box.x+box.width<=391 && box.y>=-1 && box.y+box.height<=845) }).toBe(true)
  await group.getByRole('button',{name:/Маша Ершова/}).click()
  const detail=page.getByRole('dialog',{name:'Карточка занятия',exact:true})
  await expect(detail).toContainText('Маша Ершова')
  await expect(detail).not.toContainText('Галина Родина')
})
