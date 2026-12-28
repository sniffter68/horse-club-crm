import { test, expect, type Page, type Locator } from './fixtures'
import type { Lesson } from '../src/pages/schedule/types'

test('lesson horse warnings follow explicit service direction before name and capacity', async ({ page }) => {
  await setup(page)
  const horseId = id(70)
  const horse = { id: horseId, name: 'Валдай', status: 'active', isUnavailable: false, maxDailyMinutes: 240,
    maxDailyWorkloadMinutes: 240, maxRiderWeight: 100, allowWalk: false, allowGroup: false, allowSpecial: true }
  const walk = { ...service, title: 'Фотосессия', name: 'Фотосессия', maxCapacity: 6, serviceDirection: 'allowWalk' }
  const special = { ...service, id: id(71), title: 'Прогулка', name: 'Прогулка', serviceDirection: 'allowSpecial' }
  await page.route('**/api/services?*', route => route.fulfill({ json: [walk, special], headers: { 'x-total-count': '2' } }))
  await page.route('**/api/horses?*', route => route.fulfill({ json: [horse], headers: { 'x-total-count': '1' } }))
  const directions: string[] = []
  await page.route('**/api/bookings/availability?*', route => {
    const params = new URL(route.request().url()).searchParams
    if (params.get('serviceId')) directions.push(`${params.get('serviceId')}:${params.get('serviceDirection')}`)
    return route.fulfill({ json: { horseWorkloads: [{ horseId, status: 'AVAILABLE', currentWorkloadMinutes: 0, maxDailyWorkloadMinutes: 240 }], arenaOccupancy: [] } })
  })
  await page.goto('/schedule')
  await page.getByRole('button', { name: 'Записать на тренировку', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Записать на тренировку', exact: true })
  await choose(page, drawer, 'Услуга', walk.name)
  await expect.poll(() => directions.includes(`${walk.id}:allowWalk`)).toBe(true)
  await choose(page, drawer, 'Лошадь', 'Валдай · направление отключено')
  await expect(drawer.getByRole('status').filter({ hasText: 'Направление «Прогулки и выезды» отключено' })).toBeVisible()
  await choose(page, drawer, 'Услуга', special.name)
  await expect.poll(() => directions.includes(`${special.id}:allowSpecial`)).toBe(true)
  await expect(drawer.getByRole('status').filter({ hasText: 'Направление «Прогулки и выезды» отключено' })).toHaveCount(0)
})

for (const width of [1440, 390]) test(`optional horse creates an unpaid individual lesson at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 })
  const state = await setup(page)
  await page.route(`**/api/clients/${id(1)}`, route => route.fulfill({ json: { ...client, memberships: [] } }))
  await page.goto('/schedule')
  await page.getByRole('button', { name: 'Записать на тренировку', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Записать на тренировку', exact: true })
  await choose(page, drawer, 'Клиент', client.name)
  await choose(page, drawer, 'Услуга', service.name)
  await choose(page, drawer, 'Тренер', trainer.name)
  const horse = drawer.getByRole('combobox', { name: 'Лошадь', exact: true })
  await horse.focus(); await horse.press('ArrowDown')
  await expect(page.locator('.ant-select-dropdown:visible').filter({ hasText: 'Назначить позже / Не выбрана' })).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(drawer).toContainText('Оплатить позже (отложенный платёж)')
  await drawer.getByRole('button', { name: 'Записать на тренировку', exact: true }).click()
  await expect(drawer).not.toBeVisible()
  expect(state.posts[0].horseId || undefined).toBeUndefined()
  expect(state.posts[0].membershipId).toBeUndefined()
  expect(state.receipts).toHaveLength(0)
  await expect(page.locator('.fc-event').first()).toContainText('Без лошади')
  await page.locator('.fc-event').first().click()
  await expect(page.getByRole('dialog', { name: 'Карточка занятия' })).toContainText('Не оплачено')
  await page.getByRole('dialog', { name: 'Карточка занятия' }).getByRole('button', { name: 'Закрыть шторку' }).click()
  const grouping = page.getByRole('combobox', { name: 'Группировка расписания' })
  if (width < 768) await page.getByRole('button', { name: 'Фильтры', exact: true }).click()
  await grouping.focus(); await grouping.press('ArrowDown'); await page.getByTitle('По лошадям', { exact: true }).click()
  await expect(page.getByRole('region', { name: 'Без лошади', exact: true }).locator('.resource-booking')).toContainText('Без лошади')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.screenshot({ path: `test-results/optional-horse-${width}.png`, animations: 'disabled' })
})

for (const width of [1440, 390]) for (const source of ['lesson', 'direct', 'wrapped', 'failed']) test(`cash desk resolves a prefilled client outside the first page from ${source} at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 })
  const state = await setup(page, 0)
  state.lesson!.status = 'COMPLETED'
  if (source !== 'lesson') state.lesson!.bookings[0].client = { ...client, name: '' }
  const firstPage = Array.from({ length: 8 }, (_, index) => ({ ...client, id: id(80 + index), name: `Другой клиент ${index}` }))
  await page.route('**/api/clients?*', route => route.fulfill({ json: firstPage, headers: { 'x-total-count': '100' } }))
  let releaseClient: (() => void) | undefined
  const clientReady = new Promise<void>(resolve => { releaseClient = resolve })
  await page.route(`**/api/clients/${client.id}`, async route => {
    await clientReady
    if (source === 'failed') return route.fulfill({ status: 404, json: { message: 'Не найден' } })
    const data = { ...client, memberships: [] }
    await route.fulfill({ json: source === 'wrapped' ? { data } : data })
  })
  await page.route(`**/api/payments/cash-desk/options/${client.id}`, route => route.fulfill({ json: {
    memberships: [], bookings: [{ id: id(5), startTime: state.lesson!.startTime, remainingAmount: 1500, lesson: { id: id(4), service } }],
  } }))
  await page.route(`**/api/lessons/${id(4)}`, route => route.fulfill({ json: state.lesson }))
  await page.goto('/schedule')
  await page.locator('.fc-event').first().click()
  await choose(page, page.getByRole('dialog', { name: 'Карточка занятия', exact: true }), 'Оплата занятия', 'Принять оплату в кассу')
  const cash = page.getByRole('dialog', { name: 'Принять оплату / Касса' })
  const clientField = cash.locator('.ant-form-item').first()
  await expect(clientField).toContainText(source === 'lesson' ? client.name : 'Клиент (загрузка...)')
  await expect(clientField).not.toContainText(client.id)
  releaseClient!()
  await expect(clientField).toContainText(source === 'failed' ? 'Клиент (загрузка...)' : client.name)
  await expect(clientField).not.toContainText(client.id)
  await expect(cash.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true })).toHaveValue('1500.00')
  const submit = cash.getByRole('button', { name: 'Провести платёж', exact: true })
  await expect(submit).toBeEnabled()
  const received = cash.getByRole('spinbutton', { name: 'Внесено клиентом, ₽', exact: true })
  await expect(received).toHaveValue('1500.00')
  await cash.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true }).fill('2000')
  await expect(received).toHaveValue('2000.00')
  await cash.getByRole('spinbutton', { name: 'Внесено клиентом, ₽', exact: true }).fill('0')
  await expect(submit).toBeDisabled()
  await cash.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true }).fill('1500')
  await expect(received).toHaveValue('0.00')
  await expect(submit).toBeDisabled()
  await choose(page, cash, 'Способ оплаты', 'Перевод на карту владельца')
  await expect(submit).toBeEnabled()
})

test('completed debt opens cash desk with the current client and lesson selected', async ({ page }) => {
  const state = await setup(page, 0)
  state.lesson!.status = 'COMPLETED'
  await page.route(`**/api/payments/cash-desk/options/${client.id}`, route => route.fulfill({ json: { memberships: [], bookings: [{ id: id(5), startTime: state.lesson!.startTime, remainingAmount: 1500, lesson: { service } }] } }))
  await page.route(`**/api/lessons/${id(4)}`, route => route.fulfill({ json: state.lesson }))
  let payment: Record<string, unknown> | undefined
  await page.route('**/api/payments/cash-desk', async route => {
    payment = route.request().postDataJSON()
    state.lesson = { ...state.lesson!, paymentStatus: 'PAID', finalPaymentAmount: 1500 }
    await route.fulfill({ status: 201, json: { id: id(45), method: 'CASH', cashChange: 0 } })
  })
  await page.goto('/schedule'); await page.locator('.fc-event').first().click()
  const detail = page.getByRole('dialog', { name: 'Карточка занятия', exact: true })
  await choose(page, detail, 'Оплата занятия', 'Принять оплату в кассу')
  const cash = page.getByRole('dialog', { name: 'Принять оплату / Касса' })
  await expect(cash.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true })).toHaveValue('1500.00')
  await cash.getByRole('button', { name: 'Провести платёж', exact: true }).click()
  await expect(cash).not.toBeVisible()
  await expect(detail.getByRole('combobox', { name: 'Оплата занятия', exact: true })).toHaveCount(0)
  expect(payment).toMatchObject({ clientId: client.id, bookingId: id(5), amount: 1500, cashGiven: 1500 })
})

for (const width of [1440, 390]) test(`cash desk can switch an unpaid individual lesson to membership at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 })
  const state = await setup(page, 0)
  await page.clock.setFixedTime(new Date('2026-10-21T08:00:00Z'))
  state.lesson!.status = 'COMPLETED'
  state.lesson!.service = { ...service, allowMembership: true }
  const membership = { id: id(40), title: '4 тренировки', type: 'fixed_lessons' as const, status: 'active' as const, totalLessons: 4, remainedLessons: 4, validFrom: '2026-10-21T07:00:00Z', validUntil: '2099-01-01', serviceId: service.id }
  await page.route(`**/api/clients/${client.id}`, route => route.fulfill({ json: { ...client, memberships: [membership, { ...membership, id: id(41), serviceId: id(99) }] } }))
  await page.route(`**/api/payments/cash-desk/options/${client.id}`, route => route.fulfill({ json: { memberships: [], bookings: [{ id: id(5), startTime: state.lesson!.startTime, remainingAmount: 1500, lesson: { id: id(4), service: state.lesson!.service } }] } }))
  await page.route(`**/api/lessons/${id(4)}`, route => route.fulfill({ json: state.lesson }))
  let debits = 0, cashPayments = 0
  await page.route('**/api/payments/cash-desk', route => { cashPayments++; return route.fulfill({ status: 500, json: {} }) })
  await page.route(`**/api/lessons/${id(4)}/pay-with-membership`, async route => {
    debits++
    expect(route.request().postDataJSON()).toEqual({ membershipId: membership.id })
    state.lesson = { ...state.lesson!, cost: 0, paymentStatus: 'PAID_BY_MEMBERSHIP', bookings: [{ ...state.lesson!.bookings[0], membership: { ...membership, remainedLessons: 3 } }] }
    await route.fulfill({ json: state.lesson })
  })
  await page.goto('/schedule')
  if (width === 390) await page.getByRole('button', { name: 'Предыдущий день', exact: true }).click()
  await page.locator('.fc-event').first().click()
  const detail = page.getByRole('dialog', { name: 'Карточка занятия', exact: true })
  const lessonLoaded = page.waitForResponse(response => response.url().endsWith(`/api/lessons/${id(4)}`) && response.request().method() === 'GET')
  await choose(page, detail, 'Оплата занятия', 'Принять оплату в кассу')
  const cash = page.getByRole('dialog', { name: 'Принять оплату / Касса' })
  await lessonLoaded
  await expect(cash.getByRole('spinbutton', { name: 'Сумма чека, ₽' })).toHaveValue('1500.00')
  await choose(page, cash, 'Способ оплаты', 'Абонемент')
  await expect(cash.getByRole('spinbutton', { name: 'Сумма чека, ₽' })).toHaveCount(0)
  await expect(cash).toContainText('Отложенная оплата: абонемент оформлен после даты занятия')
  await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0)
  await choose(page, cash, 'Способ оплаты', 'Наличные')
  await expect(cash.getByRole('spinbutton', { name: 'Сумма чека, ₽' })).toHaveValue('1500.00')
  await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0)
  await choose(page, cash, 'Способ оплаты', 'Абонемент')
  await expect(cash).toContainText('Отложенная оплата: абонемент оформлен после даты занятия')
  await expect(cash).toContainText('4 тренировки · Осталось: 4')
  await cash.getByRole('button', { name: 'Списать занятие' }).click()
  await expect(cash).not.toBeVisible()
  await expect(detail).toContainText('Абонемент: 3 / 4')
  expect(debits).toBe(1)
  expect(cashPayments).toBe(0)
})

test('lesson completion can settle an unpaid lesson with a membership', async ({ page }) => {
  const state = await setup(page, 0)
  state.lesson!.service = { ...service, allowMembership: true }
  const membership = { id: id(40), title: '4 тренировки', type: 'fixed_lessons' as const, status: 'active' as const, totalLessons: 4, remainedLessons: 1, validUntil: '2099-01-01', serviceId: service.id }
  await page.route(`**/api/clients/${client.id}`, route => route.fulfill({ json: { ...client, memberships: [membership] } }))
  let debits = 0
  await page.route(`**/api/lessons/${id(4)}/pay-with-membership`, async route => {
    debits++
    expect(route.request().postDataJSON()).toEqual({ membershipId: membership.id })
    state.lesson = { ...state.lesson!, cost: 0, paymentStatus: 'PAID_BY_MEMBERSHIP', bookings: [{ ...state.lesson!.bookings[0], membership: { ...membership, status: 'exhausted', remainedLessons: 0 } }] }
    await route.fulfill({ json: state.lesson })
  })
  await page.goto('/schedule')
  await page.locator('.fc-event').first().click()
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await page.getByRole('button', { name: 'Провести занятие' }).click()
  const complete = page.getByRole('dialog', { name: 'Провести занятие' })
  await choose(page, complete, `Абонемент или депозит для ${client.name}`, 'Абонемент · 1 посещений')
  expect(debits).toBe(0)
  await complete.getByRole('button', { name: 'Списать посещение и провести' }).click()
  await expect(complete).not.toBeVisible()
  expect(debits).toBe(0)
  expect(state.posts[0]).toMatchObject({ participants: [{ bookingId: id(5), membershipId: membership.id, attended: true, receipts: [] }] })
  expect(state.receipts).toHaveLength(0)
})

for (const width of [1440, 390]) test(`completed zero-cost debt converts to one-off transfer at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 })
  const state = await setup(page, 0)
  state.lesson = { ...state.lesson!, status: 'COMPLETED', cost: 0, paymentStatus: 'UNPAID' }
  await page.route(`**/api/payments/cash-desk/options/${client.id}`, route => route.fulfill({ json: { memberships: [], bookings: [{ id: id(5), startTime: state.lesson!.startTime, remainingAmount: 0, lesson: { service } }] } }))
  await page.route(`**/api/lessons/${id(4)}`, route => route.fulfill({ json: state.lesson }))
  let payment: Record<string, unknown> | undefined
  await page.route('**/api/payments/cash-desk', async route => {
    payment = route.request().postDataJSON()
    state.lesson = { ...state.lesson!, cost: 1750.5, paymentStatus: 'PAID', finalPaymentAmount: 1750.5 }
    await route.fulfill({ status: 201, json: { id: id(45), method: 'CARD' } })
  })
  await page.goto('/schedule'); await page.locator('.fc-event').first().click()
  const detail = page.getByRole('dialog', { name: 'Карточка занятия', exact: true })
  await choose(page, detail, 'Оплата занятия', 'Принять оплату в кассу')
  const cash = page.getByRole('dialog', { name: 'Принять оплату / Касса' })
  await expect(cash.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true })).toHaveValue('1500.00')
  await cash.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true }).fill('1750.50')
  await choose(page, cash, 'Способ оплаты', 'Перевод на карту владельца')
  await cash.getByRole('button', { name: 'Провести платёж', exact: true }).click()
  await expect(cash).not.toBeVisible()
  expect(payment).toMatchObject({ amount: 1750.5, lessonCost: 1750.5, bookingId: id(5), method: 'CARD' })
  await expect(detail.getByRole('combobox', { name: 'Оплата занятия', exact: true })).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

for (const sell of [false, true]) test(`completed unpaid lesson uses ${sell ? 'newly sold' : 'existing'} membership with retry`, async ({ page }) => {
  await page.setViewportSize({ width: sell ? 390 : 1440, height: 1000 })
  const state = await setup(page, 0)
  await page.clock.setFixedTime(new Date('2026-10-21T08:00:00Z'))
  state.lesson!.status = 'COMPLETED'
  state.lesson!.service = { ...service, allowMembership: !sell }
  const membership = { id: id(40), title: '4 тренировки', type: 'fixed_lessons', isActive: true, serviceId: service.id, totalLessons: 4, remainedLessons: 4, validFrom: '2026-10-21T07:00:00Z', validUntil: '2099-01-01' }
  await page.route(`**/api/clients/${id(1)}`, route => route.fulfill({ json: { ...client, memberships: sell ? [] : [membership] } }))
  await page.route('**/api/services?*', route => route.fulfill({ json: [{ ...service, allowMembership: true }], headers: { 'x-total-count': '1' } }))
  await page.route('**/api/pricing-plans?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  let sold = 0, attempts = 0
  await page.route(`**/api/services/${service.id}`, async route => {
    expect(route.request().postDataJSON()).toEqual({ allowMembership: true })
    state.lesson!.service = { ...service, allowMembership: true }
    await route.fulfill({ json: state.lesson!.service })
  })
  await page.route(`**/api/lessons/${id(4)}`, route => route.fulfill({ json: state.lesson }))
  await page.route('**/api/memberships', async route => {
    sold++
    expect(route.request().postDataJSON()).toMatchObject({ clientId: client.id, serviceId: service.id, totalLessons: 4 })
    await route.fulfill({ status: 201, json: { ...membership, totalPrice: '6000', cashboxPosted: true } })
  })
  await page.route(`**/api/lessons/${id(4)}/pay-with-membership`, async route => {
    attempts++
    expect(route.request().postDataJSON()).toEqual({ membershipId: membership.id })
    if (attempts === 1) return route.fulfill({ status: 409, json: { message: 'Повторите привязку' } })
    state.lesson = { ...state.lesson!, cost: 0, paymentStatus: 'PAID_BY_MEMBERSHIP', bookings: [{ ...state.lesson!.bookings[0], membership: { ...membership, type: 'fixed_lessons', remainedLessons: 3 } }] }
    await route.fulfill({ json: state.lesson })
  })
  await page.goto('/schedule')
  if (sell) await page.getByRole('button', { name: 'Предыдущий день', exact: true }).click()
  await page.locator('.fc-event').first().click()
  const detail = page.getByRole('dialog', { name: 'Карточка занятия', exact: true })
  if (sell) {
    await choose(page, detail, 'Оплата занятия', 'Продать абонемент и привязать')
    const sale = page.getByRole('dialog', { name: 'Продажа абонемента' })
    await sale.getByRole('spinbutton', { name: 'Итоговая стоимость к оплате (₽)' }).fill('6000')
    await sale.getByRole('button', { name: 'Создать абонемент', exact: true }).click()
    await expect(sale).not.toBeVisible()
    expect(attempts).toBe(0)
    await expect(detail.getByRole('combobox', { name: 'Абонемент для оплаты', exact: true })).toBeVisible()
    await expect(detail).toContainText('4 тренировки')
    await detail.getByRole('button', { name: 'Списать занятие', exact: true }).click()
  } else {
    await choose(page, detail, 'Оплата занятия', 'Списать с абонемента')
    await expect(detail).toContainText('Отложенная оплата: абонемент оформлен после даты занятия')
    await detail.getByRole('button', { name: 'Списать занятие', exact: true }).click()
  }
  await expect(detail.getByRole('alert').filter({ hasText: 'Повторите привязку' })).toBeVisible()
  await detail.getByRole('button', { name: 'Списать занятие', exact: true }).click()
  await expect(detail).toContainText('Абонемент: 3 / 4')
  await expect(detail.getByRole('combobox', { name: 'Оплата занятия', exact: true })).toHaveCount(0)
  expect(sold).toBe(sell ? 1 : 0)
  expect(attempts).toBe(2)
})

for (const status of ['COMPLETED', 'NO_SHOW'] as const) test(`past ${status} debt allows manual family membership selection and filters service`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 1000 })
  const state = await setup(page, 0)
  await page.clock.setFixedTime(new Date('2026-10-21T08:00:00Z'))
  state.lesson!.status = status
  state.lesson!.service = { ...service, allowMembership: true }
  const membership = { id: id(40), title: 'Личный', type: 'fixed_lessons' as const, status: 'active' as const, isActive: true,
    serviceId: service.id, totalLessons: 4, remainedLessons: 4, validFrom: '2026-10-21T07:00:00Z', validUntil: '2099-01-01' }
  const family = { ...membership, id: id(41), title: 'Семейный', isShared: true, ownerName: 'Ирина' }
  await page.route(`**/api/clients/${client.id}`, route => route.fulfill({ json: { ...client, memberships: [membership, family,
    { ...membership, id: id(42), title: 'Другая услуга', serviceId: id(99) },
    { ...membership, id: id(43), title: 'Будущий', validFrom: '2026-10-22T07:00:00Z' }] } }))
  let selected: string | undefined
  await page.route(`**/api/lessons/${id(4)}/pay-with-membership`, async route => {
    selected = (route.request().postDataJSON() as { membershipId: string }).membershipId
    state.lesson = { ...state.lesson!, cost: 0, paymentStatus: 'PAID_BY_MEMBERSHIP',
      bookings: [{ ...state.lesson!.bookings[0], membership: { ...family, remainedLessons: 3 } }] }
    await route.fulfill({ json: state.lesson })
  })
  await page.goto('/schedule')
  await page.getByRole('button', { name: 'Предыдущий день', exact: true }).click()
  await page.locator('.fc-event').first().click()
  const detail = page.getByRole('dialog', { name: 'Карточка занятия', exact: true })
  await choose(page, detail, 'Оплата занятия', 'Списать с абонемента')
  await expect(detail.getByRole('button', { name: 'Списать занятие', exact: true })).toBeDisabled()
  const select = detail.getByRole('combobox', { name: 'Абонемент для оплаты', exact: true })
  await select.focus(); await select.press('ArrowDown')
  const popup = page.locator('.ant-select-dropdown:visible')
  await expect(popup).toContainText('Личный')
  await expect(popup).toContainText('Семейный: Ирина')
  await expect(popup).not.toContainText('Другая услуга')
  await expect(popup).not.toContainText('Будущий')
  await select.press('ArrowDown'); await select.press('Enter')
  await expect(detail).toContainText('Отложенная оплата: абонемент оформлен после даты занятия')
  await detail.getByRole('button', { name: 'Списать занятие', exact: true }).click()
  await expect(detail).toContainText('Абонемент: 3 / 4')
  expect(selected).toBe(family.id)
})

const id = (n: number) => `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`
const client = { id: id(1), name: 'Анна Орлова', firstName: 'Анна', lastName: 'Орлова', phone: '+79991234567' }
const trainer = { id: id(2), name: 'Мария' }
const service = { id: id(3), title: 'Разовая тренировка', name: 'Разовая тренировка', price: '1500', durationMinutes: 60, maxCapacity: 1, allowMembership: false }

for (const width of [1440, 390]) test(`lesson detail stays compact with payment actions at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  const state = await setup(page, 0)
  state.lesson!.service = { ...service, allowMembership: true }
  await page.route(`**/api/clients/${client.id}`, route => route.fulfill({ json: { ...client, memberships: [] } }))
  await page.goto('/schedule')
  await page.locator('.fc-event').first().click()
  const detail = page.getByRole('dialog', { name: 'Карточка занятия', exact: true })
  await expect(detail.locator('.lesson-detail-breadcrumb')).toContainText('20 октября 2026')
  await expect(detail).toContainText('12:00–13:00')
  await expect(detail.getByRole('alert')).toHaveCount(0)
  await expect(detail.getByRole('button', { name: 'Принять оплату в кассу' })).toHaveCount(0)
  await expect(detail.getByRole('button', { name: 'Перенести' })).toBeVisible()
  await expect(detail.getByRole('button', { name: 'Оплата', exact: true })).toBeVisible()
  await expect(detail.getByRole('button', { name: 'Провести занятие' })).toBeVisible()
  const bounds = await detail.boundingBox()
  expect(bounds!.height).toBeLessThanOrEqual(900)
  expect(Math.round(bounds!.width)).toBeLessThanOrEqual(width === 390 ? width : 522)
  const statusFooter = await detail.getByRole('button', { name: 'Провести занятие' }).boundingBox()
  expect(statusFooter!.y + statusFooter!.height).toBeLessThanOrEqual(900)
  await detail.screenshot({ path: `test-results/lesson-detail-compact-${width}.png`, animations: 'disabled' })
  await choose(page, detail, 'Оплата занятия', 'Списать с абонемента')
  await expect(detail).toContainText('У клиента нет активных абонементов')
  await detail.getByText('Другие действия', { exact: true }).click()
  await expect(detail.getByRole('button', { name: 'Перенести' })).toBeVisible()
  await detail.getByText('Другие действия', { exact: true }).click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('completion lets the operator replace an exhausted membership with a newly purchased one', async ({ page }) => {
  const state = await setup(page, 0)
  const old = { id: id(60), title: 'Старый абонемент', type: 'fixed_lessons' as const, status: 'exhausted' as const,
    totalLessons: 4, remainedLessons: 0, validUntil: '2026-11-20T08:00:00Z' }
  const renewed = { ...old, id: id(61), title: 'Новый абонемент', status: 'active', remainedLessons: 4,
    validFrom: '2026-10-20T07:30:00Z', serviceId: service.id }
  state.lesson!.service = { ...service, allowMembership: true }
  state.lesson!.bookings[0].membership = old
  state.lesson!.startTime = '2026-10-20T07:00:00Z'
  state.lesson!.endTime = '2026-10-20T08:00:00Z'
  await page.route(`**/api/clients/${client.id}`, route => route.fulfill({ json: {
    ...client, memberships: [old, renewed, { ...renewed, id: id(62), serviceId: id(63), title: 'Другая услуга' }],
  } }))
  await page.goto('/schedule')
  await page.locator('.fc-event').first().click()
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await page.getByRole('button', { name: 'Провести занятие' }).click()
  const complete = page.getByRole('dialog', { name: 'Провести занятие' })
  await expect(complete).toContainText('привязанный абонемент недоступен для списания')
  await complete.getByRole('button', { name: 'Выбрать другой абонемент' }).click()
  await choose(page, complete, `Абонемент для ${client.name}`, 'Новый абонемент')
  await complete.getByRole('button', { name: 'Списать посещение и провести' }).click()
  await expect(complete).not.toBeVisible()
  expect(state.posts[0]).toMatchObject({ membershipReplacements: [{ bookingId: id(5), membershipId: renewed.id }] })
})

test('trainer can be replaced inside cash payment before receipt is posted', async ({ page }) => {
  const state = await setup(page, 0)
  const replacement = { ...trainer, id: id(99), name: 'Ольга' }
  await page.route('**/api/trainers?*', route => route.fulfill({ json: [trainer, replacement], headers: { 'x-total-count': '2' } }))
  await page.route(`**/api/lessons/${id(4)}`, route => route.fulfill({ json: state.lesson }))
  await page.route(`**/api/lessons/${id(4)}/trainer`, async route => {
    state.lesson = { ...state.lesson!, trainer: replacement }
    await route.fulfill({ json: state.lesson })
  })
  await page.route(`**/api/payments/cash-desk/options/${client.id}`, route => route.fulfill({ json: { memberships: [], bookings: [
    { id: id(5), startTime: state.lesson!.startTime, remainingAmount: 1500, lesson: { id: id(4), service } },
  ] } }))
  await page.route('**/api/payments/cash-desk', async route => {
    expect(state.lesson?.trainer.id).toBe(replacement.id)
    expect(route.request().postDataJSON()).toMatchObject({ bookingId: id(5), method: 'CARD' })
    state.lesson = { ...state.lesson!, paymentStatus: 'PAID', finalPaymentAmount: 1500 }
    await route.fulfill({ status: 201, json: { id: id(45), method: 'CARD' } })
  })
  await page.goto('/schedule'); await page.locator('.fc-event').first().click()
  const detail = page.getByRole('dialog', { name: 'Карточка занятия', exact: true })
  await choose(page, detail, 'Оплата занятия', 'Принять оплату в кассу')
  const cash = page.getByRole('dialog', { name: 'Принять оплату / Касса' })
  const trainerSelect = cash.getByRole('combobox', { name: 'Тренер', exact: true })
  await trainerSelect.fill('Ольга')
  await trainerSelect.press('ArrowDown')
  await trainerSelect.press('Enter')
  await expect(cash.getByText('Начисление получит: Ольга.', { exact: false })).toBeVisible()
  await expect(detail.getByText('Начисление получит: Ольга.', { exact: false })).toHaveCount(1)
  await choose(page, cash, 'Способ оплаты', 'Перевод на карту владельца')
  await cash.getByRole('button', { name: 'Провести платёж', exact: true }).click()
  await expect(cash).not.toBeVisible()
  await expect(detail.getByText('Тренер зафиксирован после оплаты', { exact: true })).toBeVisible()
})

for (const width of [1440, 390]) test(`trainer settlement replacement and payment lock at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 })
  const state = await setup(page, 0)
  const replacement = { ...trainer, id: id(99), name: 'Ольга', allowIndividual: false }
  await page.route('**/api/trainers?*', route => route.fulfill({ json: [trainer, replacement] }))
  await page.route(`**/api/lessons/${id(4)}/trainer`, async route => {
    expect(route.request().postDataJSON()).toEqual({ trainerId: replacement.id })
    state.lesson = { ...state.lesson!, trainer: replacement }
    await route.fulfill({ json: state.lesson })
  })
  await page.goto('/schedule'); await page.locator('.fc-event').first().click()
  const detail = page.getByRole('dialog', { name: 'Карточка занятия', exact: true })
  await choose(page, detail, 'Тренер', 'Ольга')
  await expect(detail.getByText('Начисление получит: Ольга.', { exact: false })).toBeVisible()
  await expect(detail.getByText('не входит в специализацию', { exact: false })).toBeVisible()
  await detail.screenshot({ path: `test-results/trainer-replacement-${width}.png`, animations: 'disabled' })
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await detail.getByRole('button', { name: 'Провести занятие' }).click()
  const completion = page.getByRole('dialog', { name: 'Провести занятие', exact: true })
  await expect(completion.getByRole('combobox', { name: 'Способ оплаты' })).toBeEnabled()
  await expect(completion).toContainText('Ольга')
  await completion.getByRole('button', { name: 'Оплатить и провести занятие', exact: true }).click()
  await expect(detail.getByText('Тренер зафиксирован после оплаты', { exact: true })).toBeVisible()
  await expect(detail.getByRole('combobox', { name: 'Тренер', exact: true })).toHaveCount(0)
  expect(state.lesson?.trainer.id).toBe(replacement.id)
  expect(state.receipts).toHaveLength(1)
  await detail.screenshot({ path: `test-results/trainer-settlement-${width}.png`, animations: 'disabled' })
})

test('client preferred trainer remains editable and manual trainer reaches lesson payload', async ({ page }) => {
  const state = await setup(page)
  const other = { id: id(22), name: 'Другой тренер', isActive: true }
  await page.route('**/api/trainers?*', route => route.fulfill({ json: [trainer, other], headers: { 'x-total-count': '2' } }))
  await page.route(`**/api/clients/${client.id}`, route => route.fulfill({ json: { ...client, preferredTrainerId: trainer.id, memberships: [] } }))
  await page.goto('/schedule')
  await page.getByRole('button', { name: 'Записать на тренировку', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Записать на тренировку', exact: true })
  await choose(page, drawer, 'Клиент', client.name)
  await choose(page, drawer, 'Услуга', service.name)
  await expect(drawer.getByRole('combobox', { name: 'Тренер', exact: true })).toBeEnabled()
  await choose(page, drawer, 'Тренер', other.name)
  await drawer.getByRole('button', { name: 'Записать на тренировку', exact: true }).click()
  await expect(drawer).not.toBeVisible()
  expect(state.posts[0].trainerId).toBe(other.id)
})

for (const width of [1440, 390]) for (const count of [2, 3]) test(`independent lessons split into ${count} lanes at ${width}px`, async ({ page }) => {
  test.setTimeout(60000)
  await page.setViewportSize({ width, height: 1000 })
  const state = await setup(page, 0)
  if (width === 390) await page.addInitScript(() => localStorage.setItem('horsecrm.color_mode', 'dark'))
  const lessons = Array.from({ length: count }, (_, i) => ({
    ...state.lesson!, id: id(60 + i), prepaymentAmount: i === 0 ? 1500 : 0, paymentStatus: i === 0 ? 'PAID' : 'UNPAID',
    arena: { id: id(99), name: 'Большой манеж', capacity: 6, description: null, isUnavailable: false, createdAt: '', updatedAt: '' },
    bookings: [{ ...state.lesson!.bookings[0], id: id(70 + i),
      client: { ...client, id: id(80 + i), name: `Всадник ${i + 1}`, firstName: 'Всадник', lastName: String(i + 1) },
      horse: { id: id(90 + i), name: `Конь ${i + 1}` }, payments: [] }],
  }))
  await page.route('**/api/lessons?*', route => route.fulfill({ json: lessons }))
  await page.goto('/schedule')
  const verify = async (cards: Locator) => {
    await expect(cards).toHaveCount(count)
    const boxes = await Promise.all(Array.from({ length: count }, (_, i) => cards.nth(i).boundingBox()))
    const sorted = boxes.map(box => box!).sort((a, b) => a.x - b.x)
    for (let i = 1; i < count; i++) expect(sorted[i - 1].x + sorted[i - 1].width).toBeLessThanOrEqual(sorted[i].x + 1)
    for (let i = 0; i < count; i++) {
      const card = cards.filter({ has: page.locator('.schedule-event-rider', { hasText: `Всадник ${i + 1}` }) })
      await expect(card.locator('.schedule-event-horse')).toContainText(`Конь ${i + 1}`)
      await expect(card.locator('.schedule-event-payment')).toHaveText(i === 0 ? 'Оплачено' : 'Не оплачено')
      await expect(card.locator('.schedule-event-meta')).toContainText('Большой манеж')
      await card.focus(); await card.press('Enter')
      const detail = page.getByRole('dialog', { name: 'Карточка занятия', exact: true })
      await expect(detail).toContainText(`Всадник ${i + 1}`)
      await expect(detail).toContainText(`Конь ${i + 1}`)
      await expect(detail).not.toContainText(`Всадник ${(i + 1) % count + 1}`)
      await detail.getByRole('button', { name: 'Закрыть шторку' }).click()
      await expect(detail).not.toBeVisible()
    }
  }
  if (width === 1440) {
    await expect(page.locator('.schedule-overlap-block')).toHaveCount(1)
    await expect(page.locator('.schedule-overlap-block')).toHaveAttribute('data-schedule-entry-count', String(count))
    for (let i=0;i<count;i++) {
      await page.locator('.fc-event').first().click()
      const group = page.getByRole('dialog',{name:new RegExp(`· ${count} занятия`)})
      const choice = group.getByRole('button',{name:new RegExp(`Всадник ${i+1}.*Конь ${i+1}`)})
      await expect(choice).toContainText(i === 0 ? 'Оплачено' : 'Не оплачено')
      await choice.click()
      const detail = page.getByRole('dialog', { name: 'Карточка занятия', exact: true })
      await expect(detail).toContainText(`Всадник ${i + 1}`)
      await expect(detail).toContainText(`Конь ${i + 1}`)
      await expect(detail).not.toContainText(`Всадник ${(i + 1) % count + 1}`)
      await detail.getByRole('button', { name: 'Закрыть шторку' }).click()
      await expect(detail).not.toBeVisible()
    }
  } else await verify(page.locator('.fc-event'))
  await page.screenshot({ path: `test-results/calendar-parallel-${count}-${width}.png`, animations: 'disabled' })
  if (width === 1440) {
    await page.getByRole('button', { name: 'День', exact: true }).click()
    await verify(page.locator('.fc-event'))
    await page.screenshot({ path: `test-results/calendar-day-parallel-${count}-${width}.png`, animations: 'disabled' })
  }
  if (width < 768) await page.getByRole('button', { name: 'Фильтры', exact: true }).click()
  const grouping = page.getByRole('combobox', { name: 'Группировка расписания' })
  await grouping.scrollIntoViewIfNeeded()
  await grouping.focus(); await grouping.press('ArrowDown'); await grouping.press('ArrowDown'); await grouping.press('Enter')
  if (width < 768) await page.getByRole('button', { name: 'Все интервалы', exact: true }).click()
  await verify(page.locator('.resource-booking'))
  await page.screenshot({ path: `test-results/independent-lessons-${count}-${width}.png`, animations: 'disabled' })
})

async function setup(page: Page, prepaid?: number, group = false, trainerParticipation = true) {
  const selectedService = group ? { ...service, title: 'Экскурсия', name: 'Экскурсия', isPerPerson: true, price: '500', trainerParticipation } : service
  await page.clock.setFixedTime(new Date('2026-10-20T08:00:00Z'))
  await page.addInitScript(() => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session'); localStorage.setItem('horsecrm.role', 'ADMIN'); localStorage.setItem('horsecrm.email', 'qa@example.com')
  })
  const state = { lesson: undefined as Lesson | undefined, receipts: [] as { id: string; amount: number; method: string; description: string }[], posts: [] as Record<string, unknown>[], fail: false }
  const makeLesson = (amount: number): Lesson => ({ id: id(4), status: 'SCHEDULED', startTime: '2026-10-20T09:00:00Z', endTime: '2026-10-20T10:00:00Z',
    trainer, service, arena: null, cost: 1500, prepaymentAmount: amount, prepaymentMethod: 'CASH', finalPaymentAmount: 0,
    paymentStatus: amount === 1500 ? 'PAID' : amount ? 'PARTIALLY_PAID' : 'UNPAID', bookings: [{ id: id(5), client, horse: null, membership: null, costAmount: 1500,
      payments: amount ? [{ status: 'PAID', amount }] : [] }] })
  if (prepaid !== undefined) state.lesson = makeLesson(prepaid)
  for (const [resource, rows] of Object.entries({ clients: [client], trainers: [trainer], services: [selectedService], horses: [], arenas: [] })) {
    await page.route(`**/api/${resource}?*`, route => route.fulfill({ json: rows, headers: { 'x-total-count': String(rows.length) } }))
  }
  await page.route('**/api/settings/club-schedule', route => route.fulfill({ json: { openTime: '09:00', closeTime: '21:00', daysOfWeekOff: [] } }))
  await page.route('**/api/horses/workload?*', route => route.fulfill({ json: [] }))
  await page.route('**/api/bookings/horse-issues?*', route => route.fulfill({ json: [] }))
  await page.route('**/api/bookings?*', route => route.fulfill({ json: [] }))
  await page.route('**/api/bookings/availability?*', route => route.fulfill({ json: { horseWorkloads: [], arenaOccupancy: [] } }))
  await page.route(`**/api/lessons/${id(4)}/refund-quote`, route => route.fulfill({ json: {
    cancelled: false, refundMethod: 'CASH', participants: [{ id: id(5), name: client.name, cost: 1500 }],
    receipts: prepaid ? [{ id: id(7), bookingId: id(5), method: 'CASH', client, amount: prepaid }] : [],
    balances: [{ cashbox: 'MAIN', method: 'CASH', balance: 10000 }],
  } }))
  await page.route('**/api/lessons?*', route => route.fulfill({ json: state.lesson ? [state.lesson] : [] }))
  await page.route('**/api/lessons', async route => {
    const body = route.request().postDataJSON(); state.posts.push(body)
    state.lesson = { ...makeLesson(body.prepaymentAmount ?? 0), startTime: body.startTime, endTime: new Date(+new Date(body.startTime) + body.durationMinutes * 60000).toISOString() }
    state.lesson.trainer = body.trainerId ? trainer : null
    state.lesson.service = selectedService
    state.lesson.cost = body.cost
    state.lesson.participantsCount = body.participantsCount
    state.lesson.pricePerPerson = body.pricePerPerson
    state.lesson.bookings[0].costAmount = body.cost
    if (body.prepaymentAmount) state.receipts.push({ id: id(6), amount: body.prepaymentAmount, method: body.prepaymentMethod, description: 'Предоплата за занятие' })
    return route.fulfill({ status: 201, json: state.lesson })
  })
  await page.route(`**/api/lessons/${id(4)}/complete`, async route => {
    if (state.fail) return route.fulfill({ status: 500, json: { message: 'Не удалось провести доплату' } })
    const body = route.request().postDataJSON(); state.posts.push(body)
    const lesson = state.lesson!
    const receipt = body.participants?.[0]?.receipts[0]
    if (receipt) {
      body.payRemaining = true
      body.paymentMethod = receipt.method
      expect(receipt.amount).toBe(Number(lesson.cost) - Number(lesson.prepaymentAmount))
    }
    if (body.payRemaining && lesson.status !== 'COMPLETED' && Number(lesson.prepaymentAmount) < Number(lesson.cost)) {
      lesson.finalPaymentAmount = Number(lesson.cost) - Number(lesson.prepaymentAmount); lesson.paymentStatus = 'PAID'
      state.receipts.push({ id: id(7), amount: Number(lesson.finalPaymentAmount), method: body.paymentMethod, description: 'Доплата за занятие' })
    }
    lesson.status = 'COMPLETED'
    return route.fulfill({ json: lesson })
  })
  await page.route('**/api/payments/shifts/current', route => route.fulfill({ json: null }))
  await page.route('**/api/finance/journal?*', route => route.fulfill({ json: {
    total: state.receipts.length,
    data: state.receipts.map(receipt => ({ ...receipt, amount: String(receipt.amount), kind: 'INCOME',
      at: '2026-10-20T08:00:00Z', clientName: client.name, cashier: 'qa@example.com' })),
  } }))
  await page.route('**/api/finance/expenses?*', route => route.fulfill({ json: { data: [], total: 0 } }))
  await page.route('**/api/finance/summary?*', route => {
    const cash = state.receipts.filter(r => r.method === 'CASH').reduce((sum, r) => sum + r.amount, 0)
    const card = state.receipts.filter(r => r.method === 'CARD').reduce((sum, r) => sum + r.amount, 0)
    return route.fulfill({ json: { totalCash: cash, totalCard: card, totalRevenue: cash + card, balanceCash: cash, balanceCard: card, balanceTotal: cash + card, totalExpenses: 0, totalExpensesCash: 0, totalExpensesCard: 0, netTotal: cash + card, operationsCount: state.receipts.length,
      operations: state.receipts.map(r => ({ ...r, service: { title: r.description }, client, paidAt: '2026-10-20T08:00:00Z', cashier: { email: 'qa@example.com' }, status: 'PAID' })) } })
  })
  return state
}

async function choose(page: Page, form: Locator, label: string, text: string) {
  if (label === 'Оплата занятия') {
    if (await form.getByRole('button', { name: 'Оплата', exact: true }).getAttribute('aria-expanded') === 'false') {
      await form.getByRole('button', { name: 'Оплата', exact: true }).click()
    }
    if (text === 'Принять оплату в кассу') text = 'Разовое занятие'
    if (text === 'Продать абонемент и привязать') text = 'Занятие по абонементу'
  }
  const select = form.getByRole('combobox', { name: new RegExp(`${label}$`) })
  await select.locator('xpath=ancestor::div[contains(@class,"ant-select-selector")]').click()
  await page.locator('.ant-select-dropdown:visible').getByText(text, { exact: text === 'Абонемент' }).click()
}

for (const { width, trainerParticipation } of [
  { width: 1440, trainerParticipation: true },
  { width: 390, trainerParticipation: true },
  { width: 390, trainerParticipation: false },
]) test(`excursion for 20 guests ${trainerParticipation ? 'with' : 'without'} trainer at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 })
  const state = await setup(page, undefined, true, trainerParticipation)
  await page.goto('/schedule')
  await page.getByRole('button', { name: 'Записать на тренировку', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Записать на тренировку', exact: true })
  await choose(page, form, 'Услуга', 'Экскурсия')
  if (trainerParticipation) await choose(page, form, 'Тренер', trainer.name)
  else {
    await expect(form.getByRole('combobox', { name: 'Тренер', exact: true })).toHaveCount(0)
    await expect(form.getByText('Начисление тренеру', { exact: false })).toHaveCount(0)
  }
  await choose(page, form, 'Клиент', client.name)
  await form.getByRole('button', { name: '20', exact: true }).click()
  await expect(form.getByLabel('Количество участников')).toHaveValue('20')
  await expect(form.getByLabel('Итоговая стоимость (₽)')).toHaveValue('10000.00')
  await expect(form).toContainText('Для экскурсий выбор лошади необязателен')
  await form.getByRole('radio', { name: 'Внесена предоплата' }).check()
  await form.getByLabel('Сумма предоплаты (₽)').fill('3000')
  await form.getByRole('button', { name: 'Записать на тренировку', exact: true }).click()
  await expect(form).not.toBeVisible()
  expect(state.posts[0]).toMatchObject({ participantsCount: 20, pricePerPerson: 500, cost: 10000, prepaymentAmount: 3000 })
  expect(state.posts[0].trainerId).toBe(trainerParticipation ? trainer.id : undefined)
  expect(state.lesson?.bookings[0].horse).toBeNull()
  await page.goto('/cash-desk')
  await expect(page.locator('#cash-journal').getByText('Предоплата за занятие')).toBeVisible()
  expect(state.receipts[0].amount).toBe(3000)
  await page.goto('/schedule')
  await page.locator('.fc-event').first().click()
  const detail = page.getByRole('dialog', { name: 'Карточка занятия' })
  await expect(detail).toContainText('20 чел.')
  if (!trainerParticipation) {
    let moves = 0
    await page.route(`**/api/lessons/${id(4)}/reschedule`, route => {
      const body = route.request().postDataJSON()
      expect(body.trainerId).toBeUndefined()
      expect(body.durationMinutes).toBe(90)
      const lesson = state.lesson!
      lesson.endTime = new Date(+new Date(body.startTime) + body.durationMinutes * 60000).toISOString()
      moves++
      return route.fulfill({ json: lesson })
    })
    if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
    await detail.getByRole('button', { name: 'Перенести' }).click()
    const move = page.getByRole('dialog', { name: 'Перенос занятия' })
    await expect(move.getByRole('combobox', { name: 'Тренер', exact: true })).toHaveCount(0)
    await move.getByLabel('Длительность, мин').fill('90')
    await move.getByRole('button', { name: 'Сохранить перенос' }).click()
    await expect(move).not.toBeVisible()
    expect(moves).toBe(1)
    await page.locator('.fc-event').first().click()
  }
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await page.getByRole('button', { name: 'Провести занятие' }).click()
  const completion = page.getByRole('dialog', { name: 'Провести занятие' })
  await expect(completion).toContainText(/7\s000 ₽/)
  await choose(page, completion, 'Способ оплаты', 'Перевод на карту владельца')
  await page.screenshot({ path: `test-results/excursion-${width}${trainerParticipation ? '' : '-without-trainer'}.png`, fullPage: true, animations: 'disabled' })
  await completion.getByRole('button', { name: 'Оплатить и провести занятие', exact: true }).click()
  await expect(completion).not.toBeVisible()
  expect(state.receipts.map(row => row.amount)).toEqual([3000, 7000])
})

for (const width of [1440, 390]) test(`cash prepayment and card completion appear in cashbox at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 })
  const state = await setup(page)
  await page.goto('/schedule')
  await page.getByRole('button', { name: 'Записать на тренировку', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Записать на тренировку', exact: true })
  await choose(page, form, 'Услуга', service.title)
  await choose(page, form, 'Тренер', trainer.name)
  await choose(page, form, 'Клиент', client.name)
  await expect(form.getByLabel('Стоимость услуги (₽)')).toHaveValue('1500.00')
  await form.getByRole('radio', { name: 'Внесена предоплата' }).check()
  await form.getByLabel('Сумма предоплаты (₽)').fill('500')
  await form.getByText('Наличные', { exact: true }).click()
  await form.getByRole('button', { name: 'Записать на тренировку', exact: true }).click()
  await expect(form).not.toBeVisible()
  expect(state.posts[0]).toMatchObject({ cost: 1500, prepaymentAmount: 500, prepaymentMethod: 'CASH' })
  await page.goto('/cash-desk')
  await expect(page.locator('#cash-journal').getByText('Предоплата за занятие')).toBeVisible()
  expect(state.receipts).toHaveLength(1)
  await page.goto('/schedule')
  await page.locator('.fc-event').first().click()
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await page.getByRole('button', { name: 'Провести занятие' }).click()
  const completion = page.getByRole('dialog', { name: 'Провести занятие' })
  await expect(completion).toContainText(/1\s000 ₽/)
  await choose(page, completion, 'Способ оплаты', 'Перевод на карту владельца')
  await page.screenshot({ path: `test-results/lesson-payment-${width}.png`, fullPage: true, animations: 'disabled' })
  await completion.getByRole('button', { name: 'Оплатить и провести занятие', exact: true }).click()
  await expect(completion).not.toBeVisible()
  expect(state.lesson?.paymentStatus).toBe('PAID')
  expect(state.receipts.map(r => [r.amount, r.method])).toEqual([[500, 'CASH'], [1000, 'CARD']])
  await page.goto('/cash-desk')
  await expect(page.locator('#cash-journal').getByText('Предоплата за занятие')).toBeVisible()
  await expect(page.locator('#cash-journal').getByText(/Доплата за занятие$/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('completion retains payment choice on error and fully prepaid lessons need no collection', async ({ page }) => {
  const state = await setup(page, 500)
  await page.goto('/schedule'); await page.locator('.fc-event').first().click()
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await page.getByRole('button', { name: 'Провести занятие' }).click()
  const dialog = page.getByRole('dialog', { name: 'Провести занятие' })
  await choose(page, dialog, 'Способ оплаты', 'Перевод на карту владельца')
  state.fail = true
  await dialog.getByRole('button', { name: 'Оплатить и провести занятие' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Внутренняя ошибка сервера. Попробуйте позже')
  await expect(dialog).toContainText('Перевод на карту владельца')
  state.fail = false
  await dialog.getByRole('button', { name: 'Назад', exact: true }).click()
  state.lesson!.prepaymentAmount = 1500; state.lesson!.paymentStatus = 'PAID'
  state.lesson!.bookings[0].payments = [{ amount: 1500, status: 'PAID' }]
  await page.reload(); await page.locator('.fc-event').first().click()
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await page.getByRole('button', { name: 'Провести занятие' }).click()
  await expect(dialog).toContainText('Занятие полностью предоплачено')
  await expect(dialog.getByRole('combobox', { name: 'Способ оплаты' })).toHaveCount(0)
  await dialog.getByRole('button', { name: 'Подтвердить проведение' }).click()
  await expect(dialog).not.toBeVisible()
  expect(state.receipts).toHaveLength(0)
})

for (const width of [1440, 1024, 768, 390]) test(`calendar cards show rider horse and payment at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 })
  const state = await setup(page, 500)
  const longName = 'Мария Александровна Оченьдлиннаяфамилия Тренера'
  const firstTrainer = { ...trainer, fullName: longName, scheduleColor: '#367a6b' }
  const secondTrainer = { ...trainer, id: id(41), name: 'Ольга', scheduleColor: '#76518a' }
  state.lesson!.trainer = firstTrainer
  await page.route('**/api/trainers?*', route => route.fulfill({ json: [firstTrainer, secondTrainer], headers: { 'x-total-count': '2' } }))
  state.lesson!.endTime = '2026-10-20T09:30:00Z'
  await page.route('**/api/lessons?*', route => route.fulfill({ json: [state.lesson, { ...state.lesson, id: id(40), trainer: secondTrainer, startTime: state.lesson!.endTime, endTime: '2026-10-20T10:00:00Z' }] }))
  await page.goto('/schedule')
  const event = page.locator('.fc-event').first()
  await expect(event.locator('.schedule-event-time')).toHaveText(width >= 768 ? '12:00' : '12:00–12:30')
  await expect(event.locator('.schedule-event-rider')).toHaveText(client.name)
  await expect(event.locator('.schedule-event-rider')).toBeVisible()
  await expect(event.locator('.schedule-event-rider')).toHaveCSS('font-weight', '720')
  await expect(event.locator('.schedule-event-horse')).toHaveText('Без лошади')
  await expect(event.locator('.schedule-event-payment')).toHaveText('Предоплата')
  await expect(event.locator('.schedule-event-payment')).toHaveAttribute('title', 'Предоплата: 500 ₽ / Остаток: 1 000 ₽')
  await expect(event.locator('.schedule-event-trainer')).toHaveAttribute('title', longName)
  const cardColors = await page.locator('.fc-event .schedule-event-content').evaluateAll(cards => cards.map(card => getComputedStyle(card).backgroundColor))
  expect(new Set(cardColors).size).toBe(1)
  await expect(event.locator('.schedule-event-content')).toHaveCSS('border-left-width', '4px')
  await expect(event.locator('.ant-tag, .horse-workload-badge')).toHaveCount(0)
  await expect(event).toHaveAttribute('title', new RegExp(`12:00 - 12:30.*${longName}.*Анна Орлова.*Без лошади.*Предоплата`))
  expect(await event.evaluate(el => {
    const content = el.querySelector('.schedule-event-content')!
    const horse = el.querySelector('.schedule-event-horse')!
    const outer = el.getBoundingClientRect(), inner = content.getBoundingClientRect(), line = horse.getBoundingClientRect()
    return inner.left >= outer.left && inner.right <= outer.right && inner.bottom <= outer.bottom
      && line.bottom <= outer.bottom
      && getComputedStyle(el).overflow === 'hidden' && getComputedStyle(horse).textOverflow === 'ellipsis'
      && getComputedStyle(horse).whiteSpace === 'nowrap'
  })).toBe(true)
  const first = await event.boundingBox(), next = await page.locator('.fc-event').nth(1).boundingBox()
  expect(first!.y + first!.height).toBeLessThanOrEqual(next!.y)
  await event.scrollIntoViewIfNeeded()
  await page.screenshot({ path: `test-results/calendar-compact-${width}.png`, fullPage: true, animations: 'disabled' })
  await event.focus()
  await event.press('Enter')
  const detail = page.getByRole('dialog', { name: 'Карточка занятия' })
  await expect(detail).toContainText(client.name)
  await expect(detail).toContainText(service.title)
  await expect(detail).toContainText(longName)
  await expect(detail).toContainText('Предоплата')
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await expect(detail.getByRole('button', { name: 'Провести занятие' })).toBeVisible()
})

test('calendar shows a compact excursion label or a fallback for a missing trainer', async ({ page }) => {
  const state = await setup(page, 0)
  state.lesson!.trainer = { ...trainer, name: '' }
  state.lesson!.pricePerPerson = 500
  state.lesson!.participantsCount = 20
  await page.goto('/schedule')
  await expect(page.locator('.schedule-event-trainer')).toHaveText('Экскурсия (20 чел.)')
  await expect(page.locator('.schedule-event-count')).toHaveText('· 20 чел.')
  state.lesson!.pricePerPerson = null
  await page.reload()
  await expect(page.locator('.schedule-event-trainer')).toHaveText('Без тренера')
})

for (const width of [1440, 390]) test(`lesson deletion confirms client, membership and cash history at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 1000 })
  const state = await setup(page, 500)
  state.lesson!.bookings[0].isPaid = true
  state.lesson!.bookings[0].membership = { id: id(8), totalLessons: 8, remainedLessons: 7, validUntil: '2026-12-31T00:00:00Z' }
  let deletions = 0
  await page.route(`**/api/lessons/${id(4)}/cancel`, async route => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toMatchObject({ refund: true, refundMethod: 'CASH' })
    deletions++; state.lesson = undefined
    await route.fulfill({ json: { success: true, message: 'Занятие успешно удалено' } })
  })
  await page.goto('/schedule')
  await page.locator('.fc-event').first().click()
  const detail = page.getByRole('dialog', { name: 'Карточка занятия' })
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await detail.getByRole('button', { name: 'Отменить', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Отмена занятия', exact: true })
  await expect(confirm).toContainText('20 окт. 2026, 12:00')
  await expect(confirm).toContainText(client.name)
  await expect(confirm).toContainText('Восстановить посещение')
  await expect(confirm).toContainText('Сумма к возврату')
  await confirm.getByRole('button', { name: 'Назад', exact: true }).click()
  expect(deletions).toBe(0)
  await expect(detail).toBeVisible()
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await detail.getByRole('button', { name: 'Отменить', exact: true }).click()
  await expect(confirm).toBeVisible()
  await page.screenshot({ path: `test-results/lesson-deletion-${width}.png`, animations: 'disabled' })
  await confirm.getByRole('textbox', { name: 'Причина отмены' }).fill('По просьбе клиента')
  await confirm.getByRole('checkbox').check()
  await confirm.getByRole('button', { name: 'Отменить и вернуть 500 ₽' }).click()
  await expect(confirm).not.toBeVisible()
  await expect(detail).not.toBeVisible()
  await expect(page.getByText('Занятие отменено', { exact: true })).toBeVisible()
  await expect(page.locator('.fc-event')).toHaveCount(0)
  expect(deletions).toBe(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('lesson deletion preserves the dialog on error and blocks duplicate requests while busy', async ({ page }) => {
  const state = await setup(page, 0)
  let deletions = 0
  let finish: (() => void) | undefined
  await page.route(`**/api/lessons/${id(4)}/cancel`, async route => {
    deletions++
    if (deletions === 1) return route.fulfill({ status: 500, json: { message: 'Не удалось сохранить изменения' } })
    await new Promise<void>(resolve => { finish = resolve })
    state.lesson = undefined
    await route.fulfill({ json: { success: true } })
  })
  await page.goto('/schedule'); await page.locator('.fc-event').first().click()
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Отмена занятия', exact: true })
  const remove = confirm.getByRole('button', { name: 'Подтвердить отмену' })
  await remove.click()
  await expect(confirm.getByRole('alert')).toContainText('Внутренняя ошибка сервера. Попробуйте позже')
  await expect(page.locator('.fc-event')).toHaveCount(1)
  await remove.click()
  await expect(confirm.getByRole('button', { name: 'Назад', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(confirm).toBeVisible()
  expect(deletions).toBe(2)
  finish!()
  await expect(page.locator('.fc-event')).toHaveCount(0)
})

for (const mode of ['TRAINER', 'READ_ONLY']) test(`lesson deletion is hidden for ${mode}`, async ({ page }) => {
  await setup(page, 0)
  if (mode === 'TRAINER') await page.addInitScript(() => localStorage.setItem('horsecrm.role', 'TRAINER'))
  else await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: { role: 'ADMIN', modules:
    ['SCHEDULE', 'STABLES', 'VETERINARY', 'CASHBOX', 'STAFF_PAYROLL'].map(module => ({ module, isEnabled: true, accessLevel: module === 'SCHEDULE' ? 'READ_ONLY' : 'FULL' })) } }))
  await page.goto('/schedule')
  if (mode === 'TRAINER') {
    await expect(page).toHaveURL(/\/trainer$/)
    await expect(page.getByRole('heading', { name: 'Расписание клуба' })).toBeVisible()
  } else {
    await page.locator('.fc-event').first().click()
    await expect(page.getByRole('dialog', { name: 'Карточка занятия' })).toBeVisible()
  }
  await expect(page.getByRole('button', { name: 'Отменить', exact: true })).toHaveCount(0)
})

for (const refund of [true, false]) test(`paid cancellation sends financial choice refund=${refund}`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const state = await setup(page, 500)
  let payload: Record<string, unknown> | undefined

  await page.route(`**/api/lessons/${id(4)}/cancel`, async route => {
    payload = route.request().postDataJSON()
    state.lesson = undefined
    await route.fulfill({ json: { success: true } })
  })
  await page.goto('/schedule'); await page.locator('.fc-event').first().click()
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Отмена занятия', exact: true })
  await dialog.getByRole('textbox', { name: 'Причина отмены' }).fill('По просьбе клиента')
  if (refund) await dialog.getByRole('checkbox').check()
  else await dialog.getByRole('spinbutton').fill('0')
  await dialog.getByRole('button', { name: refund ? 'Отменить и вернуть 500 ₽' : 'Подтвердить отмену' }).click()
  await expect(dialog).not.toBeVisible()
  expect(payload).toMatchObject({ refund, reason: 'По просьбе клиента' })
  if (refund) expect(payload?.refundMethod).toBe('CASH')
})

test('refund requires cashbox FULL', async ({ page }) => {
  await setup(page, 500)
  await page.addInitScript(() => localStorage.setItem('horsecrm.role', 'MANAGER'))
  await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: { role: 'MANAGER', modules:
    ['SCHEDULE', 'STABLES', 'VETERINARY', 'CASHBOX', 'STAFF_PAYROLL'].map(module => ({ module, isEnabled: true, accessLevel: module === 'CASHBOX' ? 'READ_ONLY' : 'FULL' })) } }))
  await page.goto('/schedule'); await page.locator('.fc-event').first().click()
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Отмена занятия', exact: true })
  await dialog.getByRole('textbox', { name: 'Причина отмены' }).fill('По просьбе клиента')
  await expect(dialog.getByRole('checkbox')).toBeDisabled()
  await expect(dialog.getByRole('button', { name: 'Отменить и вернуть 500 ₽' })).toBeDisabled()
})

test('tablet: partial deposit and cash are submitted only on confirmation', async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 980 })
  const state = await setup(page, 0)
  state.lesson!.service = { ...service, allowMembership: true }
  const deposit = { id: id(80), type: 'deposit', remainingUnits: 900, validTo: '2099-01-01', status: 'active' }
  await page.route(`**/api/clients/${client.id}`, route => route.fulfill({ json: { ...client, memberships: [deposit] } }))
  await page.route(`**/api/lessons/${id(4)}/complete`, route => {
    state.posts.push(route.request().postDataJSON())
    return route.fulfill({ json: { ...state.lesson, status: 'COMPLETED' } })
  })
  await page.goto('/schedule')
  await page.locator('.fc-event').first().click()
  const detail = page.getByRole('dialog', { name: 'Карточка занятия' })
  await detail.getByRole('button', { name: 'Провести занятие', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Провести занятие' })
  await choose(page, dialog, `Абонемент или депозит для ${client.name}`, 'Депозит')
  await expect(dialog.getByRole('spinbutton')).toHaveValue('600.00')
  await dialog.screenshot({ path: 'test-results/lesson-deposit-768.png', animations: 'disabled' })
  await dialog.getByRole('button', { name: 'Назад' }).click()
  expect(state.posts).toHaveLength(0)
  await detail.getByRole('button', { name: 'Провести занятие', exact: true }).click()
  await choose(page, dialog, `Абонемент или депозит для ${client.name}`, 'Депозит')
  await dialog.getByRole('button', { name: 'Оплатить и провести занятие' }).click()
  await expect(dialog).not.toBeVisible()
  expect(state.posts).toHaveLength(1)
  expect(state.posts[0]).toMatchObject({ participants: [{ membershipId: deposit.id, attended: true,
    receipts: [{ method: 'CASH', amount: 600 }] }] })
})

for (const paid of [false, true]) test(`P0 hidden cashbox protects cancellation quote paid=${paid}`, async ({ page }) => {
  const state = await setup(page, paid ? 500 : 0)
  await page.addInitScript(() => localStorage.setItem('horsecrm.role', 'MANAGER'))
  await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: { role: 'MANAGER', modules:
    ['SCHEDULE', 'STABLES', 'VETERINARY', 'CASHBOX', 'STAFF_PAYROLL'].map(module => ({ module, isEnabled: true, accessLevel: module === 'CASHBOX' ? 'HIDDEN' : 'FULL' })) } }))
  await page.route(`**/api/lessons/${id(4)}/refund-quote`, route => route.fulfill(paid
    ? { status: 403, json: { message: 'Нет доступа к расчёту возврата' } }
    : { json: { cancelled: false, participants: [{ id: id(5), name: client.name }], receipts: [], balances: [] } }))
  const requests: Record<string, unknown>[] = []
  await page.route(`**/api/lessons/${id(4)}/cancel`, async route => {
    requests.push(route.request().postDataJSON())
    state.lesson = undefined
    await route.fulfill({ json: { success: true } })
  })
  await page.goto('/schedule')
  await page.locator('.fc-event').first().click()
  if (await page.locator('.lesson-detail-secondary:not([open])').count()) await page.getByText('Другие действия', { exact: true }).click()
  await page.getByRole('button', { name: 'Отменить', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Отмена занятия', exact: true })
  const submit = dialog.getByRole('button', { name: 'Подтвердить отмену' })
  if (paid) {
    await expect(dialog.getByRole('alert')).toBeVisible()
    await expect(submit).toBeDisabled()
    expect(requests).toHaveLength(0)
  } else {
    await submit.click()
    await expect(dialog).not.toBeVisible()
    expect(requests).toEqual([expect.objectContaining({ requestId: expect.stringMatching(/^[\da-f-]{36}$/i), refund: false })])
  }
  await expect(dialog.getByText(/Остаток|После возврата/)).toHaveCount(0)
})
