import { test, expect } from './fixtures'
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
  await expect(page.getByRole('complementary',{name:'Ближайшие окна и сводка дня'})).toBeVisible()
  await expect(page.locator('.schedule-window-row')).toHaveCount(3)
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
  await expect(page.locator('.fc-event')).toHaveCount(27)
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
