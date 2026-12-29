import { test, expect, type Page } from './fixtures'

for (const width of [1280, 390]) test(`client memberships hide completed records until disclosure at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  const clientId = '00000000-0000-4000-8000-000000000091'
  await page.route('**/api/clients?*', route => route.fulfill({ json: [{ ...client, id: clientId }], headers: { 'x-total-count': '1' } }))
  await page.route(`**/api/clients/${clientId}`, route => route.fulfill({ json: { ...client, id: clientId, memberships: [
    { id: 'active', isActive: true, totalLessons: 8, remainedLessons: 1, validUntil: '2099-01-01', pricingPlan: { name: 'Действующий тариф' }, payments: [] },
    { id: 'exhausted', isActive: false, totalLessons: 8, remainedLessons: 0, validUntil: '2099-01-01', pricingPlan: { name: 'Завершённый тариф' }, payments: [] },
  ], boardingContracts: [], payments: [], bookings: [] } }))
  await page.goto('/clients')
  await page.getByRole('button', { name: 'Анна Орлова', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Карточка клиента' })
  await dialog.getByRole('tab', { name: /Абонементы/ }).click()
  await expect(dialog.getByText('Завершённый тариф', { exact: true })).toBeHidden()
  const show = dialog.getByRole('button', { name: 'Показать завершённые (1)', exact: true })
  await expect(show).toHaveAttribute('aria-expanded', 'false')
  await show.focus(); await show.press('Enter')
  await expect(dialog.getByText('Завершённый тариф', { exact: true })).toBeVisible()
  await dialog.getByRole('button', { name: 'Скрыть завершённые', exact: true }).click()
  await expect(dialog.getByText('Завершённый тариф', { exact: true })).toBeHidden()
})

for (const width of [1280, 390]) test(`family membership access adds, retries and revokes at ${width}px`, async ({ page }) => {
  test.setTimeout(45000)
  await page.setViewportSize({ width, height: 900 })
  const ownerId = '00000000-0000-4000-8000-000000000031'
  const childId = '00000000-0000-4000-8000-000000000032'
  const membershipId = '00000000-0000-4000-8000-000000000033'
  const mother = { ...client, id: ownerId, name: 'Елена Смирнова', firstName: 'Елена', lastName: 'Смирнова' }
  const child = { ...client, id: childId, name: 'Мария Смирнова', firstName: 'Мария', lastName: 'Смирнова', membership: null }
  let members: { clientId: string; client: typeof child }[] = []
  let reject = true
  await page.route('**/api/clients?*', route => route.fulfill({ json: [mother, child], headers: { 'x-total-count': '2' } }))
  await page.route(`**/api/clients/${ownerId}`, route => route.fulfill({ json: { ...mother, memberships: [{
    id: membershipId, totalLessons: 8, remainedLessons: 4, validUntil: '2099-01-01T00:00:00Z', isActive: true,
    members, payments: [], pricingPlan: { id: 'plan', name: 'Семейный — 8 занятий' },
  }], boardingContracts: [], payments: [], bookings: [] } }))
  await page.route(`**/api/memberships/${membershipId}/members`, async route => {
    expect(route.request().postDataJSON()).toEqual({ clientId: childId })
    if (reject) return route.fulfill({ status: 409, json: { message: 'Доступ изменился. Повторите действие.' } })
    members = [{ clientId: childId, client: child }]
    await route.fulfill({ status: 201, json: members[0] })
  })
  await page.route(`**/api/memberships/${membershipId}/members/${childId}`, async route => {
    expect(route.request().method()).toBe('DELETE'); members = []
    await route.fulfill({ json: { membershipId, clientId: childId } })
  })
  await page.goto('/clients')
  await page.getByRole('button', { name: mother.name, exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Карточка клиента' })
  await dialog.getByRole('tab', { name: /Абонементы/ }).click()
  const section = dialog.getByRole('region', { name: 'Совместный доступ' })
  await section.getByRole('button', { name: 'Добавить клиента', exact: true }).click()
  const search = section.getByRole('combobox', { name: 'Клиент для совместного доступа' })
  await search.fill('Мария')
  await expect(page.locator('.ant-select-dropdown:visible').getByText(/Мария Смирнова/)).toBeVisible()
  await search.press('ArrowDown'); await search.press('Enter')
  await section.getByRole('button', { name: 'Добавить клиента', exact: true }).click()
  await expect(section.getByRole('alert')).toContainText('Доступ изменился')
  reject = false
  await section.getByRole('button', { name: 'Добавить клиента', exact: true }).click()
  await expect(section.getByRole('button', { name: 'Отвязать клиента' })).toBeVisible()
  await expect(section).toContainText('Мария Смирнова')
  await page.screenshot({ path: `test-results/shared-family-${width}.png`, fullPage: true })
  await section.getByRole('button', { name: 'Отвязать клиента' }).click()
  await page.getByRole('button', { name: 'Отключить доступ', exact: true }).click()
  await expect(section).toContainText('Дополнительных участников нет')
})

test('family membership beneficiary sees owner badge without owner mutation controls', async ({ page }) => {
  const childId = '00000000-0000-4000-8000-000000000032'
  const child = { ...client, id: childId, name: 'Мария Смирнова', firstName: 'Мария', lastName: 'Смирнова' }
  await page.route('**/api/clients?*', route => route.fulfill({ json: [child], headers: { 'x-total-count': '1' } }))
  await page.route(`**/api/clients/${childId}`, route => route.fulfill({ json: { ...child, memberships: [{
    id: '00000000-0000-4000-8000-000000000033', isShared: true, ownerName: 'Елена Смирнова', totalLessons: 8,
    remainedLessons: 4, validUntil: '2099-01-01T00:00:00Z', isActive: true, payments: [], pricingPlan: null,
  }], boardingContracts: [], bookings: [], payments: [] } }))
  await page.goto('/clients'); await page.getByRole('button', { name: child.name, exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Карточка клиента' })
  await dialog.getByRole('tab', { name: /Абонементы/ }).click()
  await expect(dialog.getByText('Доступен семейный абонемент: Елена Смирнова (ост. 4 зан.)')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Добавить клиента', exact: true })).toHaveCount(0)
})

async function openClientActions(page: Page, index = 0) {
  if (page.viewportSize()!.width >= 1024) await page.getByRole('button', { name: /Действия/ }).nth(index).click()
}

const client = { id: 'client-a', name: 'Анна Орлова', firstName: 'Анна', lastName: 'Орлова',
  phone: '+79991234567', isRider: true, isPayer: true, preferences: '', createdAt: '2026-10-01T10:00:00Z',
  membership: { id: 'm-a', planName: 'Клубный · 8 занятий', remainingUnits: 5, totalUnits: 8,
    validUntil: '2099-12-31T12:00:00Z', status: 'ACTIVE' } }

test.beforeEach(async ({ page }) => {
  await page.route('**/api/services?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  await page.addInitScript(() => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.email', 'qa@example.com')
    localStorage.setItem('horsecrm.role', 'ADMIN')
  })
  await page.route('**/api/clients?*', route => route.fulfill({
    json: [client, { ...client, id: 'client-b', name: 'Борис Иванов', firstName: 'Борис', lastName: 'Иванов', membership: null }],
    headers: { 'x-total-count': '2' },
  }))
})

const saleClientId = '00000000-0000-4000-8000-000000000021'

for (const width of [1366, 1440]) test(`refund confirms a manual amount and refreshes the client card at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  const membershipId = '00000000-0000-4000-8000-000000000093'
  let refunded = false
  let requests = 0
  await page.route('**/api/clients?*', route => route.fulfill({ json: [{ ...client, id: saleClientId }], headers: { 'x-total-count': '1' } }))
  await page.route(`**/api/clients/${saleClientId}`, route => route.fulfill({ json: {
    ...client, id: saleClientId, boardingContracts: [], payments: [], bookings: [], memberships: [{
      id: membershipId, title: 'Клубный тариф', type: 'fixed_lessons', isActive: !refunded,
      cancelledAt: refunded ? '2026-12-08T10:00:00Z' : null,
      deletedAt: refunded ? '2026-12-08T10:00:00Z' : null,
      totalLessons: 8, remainedLessons: refunded ? 0 : 4, validUntil: '2099-12-31T12:00:00Z', pricingPlan: null,
      payments: [{ status: 'PAID', amount: '8000' }, { status: 'PENDING', amount: '1000' }],
    }],
  } }))
  await page.route(`**/api/memberships/${membershipId}/refund-cancel`, route => {
    requests++
    expect(route.request().method()).toBe('POST')
    expect(route.request().postDataJSON()).toEqual({ amount: 2750.5, paymentMethod: 'CASH', reason: 'Отказ клиента' })
    refunded = true
    return route.fulfill({ status: 201, json: { membership: { id: membershipId, remainedLessons: 0 }, expense: { amount: '2750.50' } } })
  })

  await page.goto('/clients')
  await page.getByRole('button', { name: 'Анна Орлова', exact: true }).first().click()
  const card = page.getByRole('dialog', { name: 'Карточка клиента' })
  await card.getByRole('tab', { name: /Абонементы/ }).click()
  const trigger = card.getByRole('button', { name: 'Возврат и аннулирование', exact: true })
  await expect(trigger).toBeVisible()
  expect(await card.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  await trigger.click()
  const dialog = page.getByRole('dialog', { name: 'Возврат и аннулирование' })
  await expect(dialog).toContainText('Клубный тариф')
  await expect(dialog).toContainText(/Справочный остаток.*4\s?000/)
  expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
  const amount = dialog.getByRole('spinbutton', { name: 'Сумма возврата (руб.)' })
  await expect(amount).toHaveValue('')
  await amount.fill('0')
  const confirm = dialog.getByRole('button', { name: 'Вернуть и аннулировать' })
  await confirm.click()
  await expect(dialog.getByText('Введите сумму больше нуля', { exact: false })).toBeVisible()
  expect(requests).toBe(0)
  await amount.fill('2750,50')
  await dialog.getByRole('combobox', { name: 'Способ возврата' }).click()
  await page.locator('.ant-select-dropdown:visible').getByText('Наличные', { exact: true }).click()
  await dialog.getByRole('textbox', { name: 'Причина / комментарий' }).fill('  Отказ клиента  ')
  await confirm.click()
  await expect(page.getByText('Возврат оформлен. Абонемент аннулирован')).toBeVisible()
  await expect(dialog).toBeHidden()
  await expect(trigger).toHaveCount(0)
  await card.getByRole('button', { name: 'Показать завершённые (1)' }).click()
  await expect(card.getByText('Аннулирован', { exact: true })).toBeVisible()
  await expect(card.getByText('0 / 8 шт.', { exact: true })).toBeVisible()
  expect(requests).toBe(1)
})

test('active membership has no refund action when cashbox permission is read-only', async ({ page }) => {
  await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: { role: 'ADMIN', modules: [
    { module: 'SCHEDULE', accessLevel: 'FULL', isEnabled: true },
    { module: 'CASHBOX', accessLevel: 'READ_ONLY', isEnabled: true },
  ] } }))
  await page.route('**/api/clients?*', route => route.fulfill({ json: [{ ...client, id: saleClientId }], headers: { 'x-total-count': '1' } }))
  await page.route(`**/api/clients/${saleClientId}`, route => route.fulfill({ json: {
    ...client, id: saleClientId, boardingContracts: [], payments: [], bookings: [], memberships: [{
      id: '00000000-0000-4000-8000-000000000093', title: 'Клубный тариф', isActive: true,
      totalLessons: 8, remainedLessons: 4, validUntil: '2099-12-31T12:00:00Z', pricingPlan: null, payments: [],
    }],
  } }))
  await page.goto('/clients')
  await page.getByRole('button', { name: 'Анна Орлова', exact: true }).first().click()
  const card = page.getByRole('dialog', { name: 'Карточка клиента' })
  await card.getByRole('tab', { name: /Абонементы/ }).click()
  await expect(card.getByRole('tabpanel').getByText('Клубный тариф', { exact: true })).toBeVisible()
  await expect(card.getByRole('button', { name: 'Возврат и аннулирование', exact: true })).toHaveCount(0)
})
for (const width of [1280, 390]) test(`client columns persist visibility and order at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  await page.goto('/clients')
  const settings = page.getByRole('button', { name: 'Настройка колонок', exact: true })
  await settings.click()
  await page.getByRole('checkbox', { name: 'Дата создания', exact: true }).check()
  await page.getByRole('button', { name: 'Дата создания: выше', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Абонемент', exact: true }).uncheck()
  await settings.click()
  await page.reload()
  await settings.click()
  await expect(page.getByRole('checkbox', { name: 'Дата создания', exact: true })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Абонемент', exact: true })).not.toBeChecked()
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('horse_crm_clients_columns_v1') || '[]') as { key: string; visible: boolean }[])
  expect(saved.findIndex(column => column.key === 'createdAt')).toBeLessThan(saved.findIndex(column => column.key === 'preferences'))
  await settings.click()
  if (width >= 768) {
    const headers = page.locator('.ant-table-thead th')
    await expect(headers).toHaveText(['Клиент', 'Телефон', 'Тип', 'Дата создания', 'Действия'])
    await expect(headers.nth(0)).toHaveClass(/ant-table-cell-fix-left/)
    await expect(headers.nth(1)).toHaveClass(/ant-table-cell-fix-left/)
    await expect(headers.last()).toHaveClass(/ant-table-cell-fix-right/)
    await page.locator('.ant-table-content').evaluate(element => { element.scrollLeft = element.scrollWidth })
    await openClientActions(page)
    await expect(page.getByRole('button', { name: 'Редактировать', exact: true }).first()).toBeVisible()
  } else {
    await expect(page.locator('.responsive-record-label').filter({ hasText: 'Абонемент' })).toHaveCount(0)
    await expect(page.locator('.responsive-record-label').filter({ hasText: 'Дата создания' }).first()).toBeVisible()
  }
  await settings.click()
  await page.getByRole('button', { name: 'Сбросить настройки', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Абонемент', exact: true })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: 'Дата создания', exact: true })).not.toBeChecked()
})

test('client column settings work when storage is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    const original = Storage.prototype.setItem
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'horse_crm_clients_columns_v1') throw new DOMException('Blocked', 'SecurityError')
      original.call(this, key, value)
    }
  })
  await page.goto('/clients')
  await page.getByRole('button', { name: 'Настройка колонок', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Роли', exact: true }).check()
  await expect(page.getByRole('status')).toContainText('браузер не разрешил сохранение')
  await expect(page.getByRole('columnheader', { name: 'Роли', exact: true })).toBeVisible()
})

test('column changes preserve search, sort and pagination', async ({ page }) => {
  await page.route('**/api/clients?*', route => route.fulfill({ json: [client], headers: { 'x-total-count': '42' } }))
  await page.goto('/clients')
  await page.getByRole('combobox', { name: 'Поиск', exact: true }).fill('Анна')
  const search = page.waitForRequest(request => new URL(request.url()).searchParams.get('q') === 'Анна')
  await page.getByRole('combobox', { name: 'Поиск', exact: true }).press('Enter')
  await search
  const sort = page.waitForRequest(request => request.url().includes('/api/clients?'))
  await page.getByRole('columnheader', { name: 'Телефон', exact: true }).click()
  await sort
  const next = page.waitForResponse(response => response.url().includes('/api/clients?'))
  await page.locator('.ant-pagination-item-2').click()
  await next
  const locationBefore = page.url()
  await page.getByRole('button', { name: 'Настройка колонок', exact: true }).click()
  const roles = page.getByRole('checkbox', { name: 'Роли', exact: true })
  await roles.focus()
  await roles.press('Space')
  await expect(roles).toBeChecked()
  await page.getByRole('button', { name: 'Настройка колонок', exact: true }).click()
  await expect(page.getByRole('combobox', { name: 'Поиск', exact: true })).toHaveValue('Анна')
  await expect(page.locator('.ant-pagination-item-2')).toHaveClass(/ant-pagination-item-active/)
  await expect(page.getByRole('columnheader', { name: 'Телефон', exact: true })).toHaveAttribute('aria-sort', 'ascending')
  expect(page.url()).toBe(locationBefore)
})

for (const width of [1366, 1400, 1440, 1024, 390]) test(`client directory fits workspace at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: width === 1440 ? 900 : 768 })
  const longClient = { ...client, firstName: 'Александра-Екатерина', lastName: 'Константинопольская',
    vkId: '123456789', preferences: 'Предпочитает индивидуальные занятия. ' + 'ДлиннаяЗаметка'.repeat(12),
    membership: { ...client.membership, planName: 'Семейный абонемент на индивидуальные занятия' } }
  await page.route('**/api/clients?*', route => route.fulfill({ json: [longClient, { ...client, membership: null }], headers: { 'x-total-count': '2' } }))
  await page.goto('/clients')
  await expect(page.getByRole('button', { name: 'Александра-Екатерина Константинопольская', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Настройка колонок', exact: true }).click()
  await page.getByRole('checkbox', { name: 'Заметки', exact: true }).check()
  await page.getByRole('button', { name: 'Настройка колонок', exact: true }).click()
  await page.getByRole('button', { name: 'Показать заметки', exact: true }).click()
  await expect(page.locator('.client-notes-popover')).toHaveText(longClient.preferences)
  await page.getByRole('button', { name: 'Показать заметки', exact: true }).click()
  const summary = page.getByRole('button', { name: /5 \/ 8 занятий/ })
  await summary.click()
  await expect(page.locator('.client-membership-plan').first()).toHaveAttribute('title', longClient.membership.planName)
  await summary.press('Escape')
  // Ant Design's fixed-column shadow extends beyond its cell by design.
  const containers = page.locator('html, .crm-workspace, .crm-main, .ant-table-cell:not(.ant-table-cell-ellipsis):not(.ant-table-cell-fix-left-last), .responsive-record-value')
  await expect.poll(() => containers.evaluateAll(elements => elements.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => ({ element: el.className || el.tagName, text: el.textContent })))).toEqual([])
  await openClientActions(page)
  const history = page.getByRole('button', { name: 'История баланса', exact: true }).first()
  await expect(history).toBeVisible()
  if (width >= 1024) await history.press('Escape')
  await expect(page.locator('.ant-popover:visible')).toHaveCount(0)
  await page.screenshot({ path: `test-results/clients-responsive-${width}.png`, fullPage: true })
})

const saleServiceId = '00000000-0000-4000-8000-000000000022'
async function expectActiveMembershipList(page: Page) {
  // Refine adds pagination and the initial state filter after the redirect.
  await expect(page).toHaveURL(url => url.pathname === '/memberships'
    && url.searchParams.get('pageSize') === '10'
    && url.searchParams.get('currentPage') === '1'
    && url.searchParams.get('filters[0][field]') === 'state'
    && url.searchParams.get('filters[0][operator]') === 'eq'
    && url.searchParams.get('filters[0][value]') === 'active')
  await expect(page.getByRole('button', { name: /^(?:plus-square )?Продать абонемент$/ })).toBeVisible()
}

async function setupSale(page: Page) {
  const state = { posts: [] as Record<string, unknown>[], receipts: [] as Record<string, unknown>[], fail: false, disabled: false,
    failure: null as null | { status: number; json: Record<string, unknown> } }
  await page.route('**/api/clients?*', route => route.fulfill({ json: [{ ...client, id: saleClientId }], headers: { 'x-total-count': '1' } }))
  await page.route('**/api/pricing-plans?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  await page.route('**/api/services?*', route => route.fulfill({ json: [{ id: saleServiceId, title: 'Выездка', price: '1250.15', allowMembership: true }], headers: { 'x-total-count': '1' } }))
  await page.route(/\/api\/memberships(?:\?.*)?$/, route => {
    if (route.request().method() !== 'POST') return route.fulfill({ json: [], headers: { 'x-total-count': '0' } })
    const payload = route.request().postDataJSON()
    state.posts.push(payload)
    if (state.failure) return route.fulfill(state.failure)
    if (!state.disabled && !state.receipts.some(row => row.requestId === payload.requestId)) state.receipts.push({ ...payload, id: 'receipt', amount: payload.totalPrice, method: payload.paymentMethod, paidAt: new Date().toISOString(),
      client: { name: 'Анна Орлова' }, service: { title: 'Выездка' }, cashier: { email: 'qa@example.com' } })
    if (state.fail) return route.fulfill({ status: 500, json: { message: 'Ответ сервера потерян' } })
    return route.fulfill({ status: 201, json: { id: 'membership', ...payload, cashboxPosted: !state.disabled } })
  })
  await page.route('**/api/payments/shifts/current', route => route.fulfill({ json: null }))
  await page.route('**/api/finance/journal?*', route => route.fulfill({ json: { data: state.receipts.map(receipt => ({
    ...receipt, kind: 'INCOME', at: receipt.paidAt, clientName: 'Анна Орлова', cashier: 'qa@example.com',
    description: 'Выездка',
  })), total: state.receipts.length } }))
  await page.route('**/api/finance/summary?*', route => {
    const cash = state.receipts.filter(row => row.method === 'CASH').reduce((sum, row) => sum + Number(row.amount), 0)
    const card = state.receipts.filter(row => row.method === 'CARD').reduce((sum, row) => sum + Number(row.amount), 0)
    return route.fulfill({ json: { totalCash: cash, totalCard: card, totalRevenue: cash + card, balanceCash: cash, balanceCard: card, balanceTotal: cash + card,
      totalExpenses: 0, totalExpensesCash: 0, totalExpensesCard: 0, netTotal: cash + card, operationsCount: state.receipts.length, operations: state.receipts } })
  })
  return state
}
async function fillSale(page: Page) {
  await page.goto(`/memberships/new?clientId=${saleClientId}`)
  const drawer = page.getByRole('dialog', { name: 'Продажа абонемента', exact: true })
  await expect(drawer.locator('.ant-select-selection-item').first()).toContainText('Анна Орлова')
  const service = drawer.getByRole('combobox', { name: 'Услуга', exact: true })
  await expect(service).toBeEnabled()
  await service.focus(); await service.press('ArrowDown')
  await expect(page.locator('.ant-select-dropdown:visible').getByText(/Выездка/)).toBeVisible()
  await expect.poll(async () => {
    const popup = await page.locator('.ant-select-dropdown:visible').boundingBox()
    return popup ? popup.x + popup.width : Infinity
  }).toBeLessThanOrEqual(page.viewportSize()!.width + 1)
  await page.screenshot({ path: `test-results/membership-service-popup-${page.viewportSize()!.width}.png` })
  await service.press('Enter')
  await drawer.getByRole('button', { name: '8 занятий', exact: true }).click()
  await expect(drawer.getByRole('spinbutton', { name: 'Итоговая стоимость к оплате (₽)', exact: true })).toHaveValue('10001.20')
  return drawer
}

for (const [method, width] of [['CASH', 1280], ['CARD', 390]] as const) test(`membership sale ${method} at ${width}px posts discounted payment to cash book`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 })
  const state = await setupSale(page)
  await page.addInitScript(() => { window.addEventListener('cash-desk-paid', () => sessionStorage.setItem('sale-event', 'paid')) })
  const drawer = await fillSale(page)
  await drawer.getByRole('spinbutton', { name: 'Итоговая стоимость к оплате (₽)', exact: true }).fill('9500.25')
  if (method === 'CARD') {
    await drawer.getByRole('combobox', { name: 'Способ оплаты' }).press('ArrowDown')
    await page.locator('.ant-select-dropdown:visible').getByText('Перевод на карту владельца', { exact: true }).click()
  }
  await expect(drawer.getByText(/Сумма .* будет автоматически учтена/)).toBeVisible()
  await page.screenshot({ path: `test-results/membership-sale-${width}.png`, fullPage: true })
  await drawer.getByRole('button', { name: 'Создать абонемент', exact: true }).click()
  await expect(page.getByText(/Абонемент оформлен, оплата .* проведена в кассу/)).toBeVisible()
  await expectActiveMembershipList(page)
  expect(state.posts).toHaveLength(1)
  expect(state.posts[0]).toMatchObject({ clientId: saleClientId, serviceId: saleServiceId, totalLessons: 8, totalPrice: 9500.25, paymentMethod: method })
  expect(await page.evaluate(() => sessionStorage.getItem('sale-event'))).toBe('paid')
  await page.goto('/cash-desk')
  await expect(page.getByText('Выездка', { exact: true }).first()).toBeVisible()
  await expect(page.getByText(/9\s500,25/).first()).toBeVisible()
  await expect(page.getByText(method === 'CASH' ? 'Наличные' : 'Перевод на карту владельца', { exact: true }).first()).toBeVisible()
  expect(state.receipts).toHaveLength(1)
  expect(state.receipts[0].method).toBe(method)
})

test('membership sale uncertain retry keeps the same payload and operation key', async ({ page }) => {
  const state = await setupSale(page)
  const drawer = await fillSale(page)
  state.fail = true
  await drawer.getByRole('button', { name: 'Создать абонемент', exact: true }).click()
  await expect(drawer.getByRole('alert').first()).toContainText('Повторите продажу')
  await expect(drawer.getByRole('combobox', { name: 'Услуга', exact: true })).toBeDisabled()
  const price = drawer.getByRole('spinbutton', { name: 'Итоговая стоимость к оплате (₽)', exact: true })
  await expect(price).toBeDisabled()
  await expect(price).toHaveValue('10001.20')
  await expect(drawer.getByRole('combobox', { name: 'Клиент', exact: true })).toBeDisabled()
  expect(state.receipts).toHaveLength(1)
  state.fail = false
  await drawer.getByRole('button', { name: 'Повторить продажу', exact: true }).click()
  await expectActiveMembershipList(page)
  expect(state.posts).toHaveLength(2)
  expect(state.posts[0]).toEqual(state.posts[1])
  expect(state.receipts).toHaveLength(1)
})

for (const status of [400, 503]) test(`membership sale ${status} after confirmed rollback preserves editable draft and uses a new key`, async ({ page }) => {
  const state = await setupSale(page)
  const drawer = await fillSale(page)
  const message = status === 400 ? 'Укажите корректную стоимость' : 'База данных не обновлена. Администратору нужно применить миграции и перезапустить сервер.'
  state.failure = { status, json: { message, details: { rollbackConfirmed: true } } }
  await drawer.getByRole('button', { name: 'Создать абонемент', exact: true }).click()
  await expect(drawer.getByRole('alert').first()).toHaveText(status === 503 ? 'Внутренняя ошибка сервера. Попробуйте позже' : message)
  await expect(drawer.getByRole('combobox', { name: 'Услуга', exact: true })).toBeEnabled()
  await expect(drawer.getByRole('spinbutton', { name: 'Итоговая стоимость к оплате (₽)', exact: true })).toHaveValue('10001.20')
  state.failure = null
  await drawer.getByRole('button', { name: 'Создать абонемент', exact: true }).click()
  await expectActiveMembershipList(page)
  expect(state.posts[0].requestId).not.toEqual(state.posts[1].requestId)
  expect(state.receipts).toHaveLength(1)
})

test('membership sale generic 500 explains uncertain outcome and keeps safe retry', async ({ page }) => {
  const state = await setupSale(page)
  const drawer = await fillSale(page)
  state.failure = { status: 500, json: { message: 'Internal server error' } }
  await drawer.getByRole('button', { name: 'Создать абонемент', exact: true }).click()
  await expect(drawer.getByRole('alert').first()).toContainText('Внутренняя ошибка сервера. Попробуйте позже')
  await expect(drawer.getByRole('alert').first()).toContainText('Результат операции пока неизвестен')
  await expect(drawer.getByRole('combobox', { name: 'Услуга', exact: true })).toBeDisabled()
  state.failure = { status: 409, json: { message: 'Проверка ещё не завершена' } }
  await drawer.getByRole('button', { name: 'Повторить продажу', exact: true }).click()
  await expect(drawer.getByRole('alert').first()).toContainText('Проверка ещё не завершена')
  await expect(drawer.getByRole('combobox', { name: 'Услуга', exact: true })).toBeDisabled()
  state.failure = null
  await drawer.getByRole('button', { name: 'Повторить продажу', exact: true }).click()
  await expectActiveMembershipList(page)
  expect(state.posts[0].requestId).toEqual(state.posts[1].requestId)
  expect(state.posts).toEqual([state.posts[0], state.posts[0], state.posts[0]])
  expect(state.receipts).toHaveLength(1)
})

test('membership sale with cashbox disabled explains absence of a cash receipt', async ({ page }) => {
  const state = await setupSale(page); state.disabled = true
  await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: { role: 'ADMIN', modules: [{ module: 'SCHEDULE', isEnabled: true, accessLevel: 'FULL' }, { module: 'CASHBOX', isEnabled: false, accessLevel: 'FULL' }] } }))
  const drawer = await fillSale(page)
  await expect(drawer.getByText('Касса клуба отключена. Абонемент будет оформлен без кассовой операции.')).toBeVisible()
  await drawer.getByRole('button', { name: 'Создать абонемент', exact: true }).click()
  await expect(page.getByText('Абонемент оформлен. Касса клуба отключена, приход не создан.')).toBeVisible()
  expect(state.receipts).toHaveLength(0)
})

test('membership sale read-only cash access prevents submission', async ({ page }) => {
  await setupSale(page)
  await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: { role: 'ADMIN', modules: [{ module: 'SCHEDULE', isEnabled: true, accessLevel: 'FULL' }, { module: 'CASHBOX', isEnabled: true, accessLevel: 'READ_ONLY' }] } }))
  await page.goto('/memberships/new')
  await expect(page.getByRole('button', { name: 'Создать абонемент', exact: true })).toBeDisabled()
})

test('membership sale handles empty catalogue, error retry and manual lesson count', async ({ page }) => {
  await setupSale(page)
  let error = true
  await page.route('**/api/services?*', route => error ? route.fulfill({ status: 500, json: { message: 'Нет связи' } }) : route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  await page.goto('/memberships/new')
  await expect(page.getByText('Не удалось загрузить услуги', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Создать абонемент', exact: true })).toBeDisabled()
  error = false
  await page.getByRole('button', { name: 'Повторить', exact: true }).click()
  const service = page.getByRole('combobox', { name: 'Услуга', exact: true })
  await service.focus(); await service.press('ArrowDown')
  await expect(page.getByText('Нет услуг для продажи абонемента', { exact: true })).toBeVisible()
  await service.press('Escape')
  await page.getByRole('button', { name: 'Создать абонемент', exact: true }).click()
  await expect(page.getByText('Выберите услугу', { exact: true }).last()).toBeVisible()
  await setupSale(page)
  const drawer = await fillSale(page)
  await drawer.getByRole('spinbutton', { name: 'Количество занятий', exact: true }).fill('5')
  await expect(drawer.getByRole('spinbutton', { name: 'Итоговая стоимость к оплате (₽)', exact: true })).toHaveValue('6250.75')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'Закрыть продажу абонемента?', exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Продолжить', exact: true }).click()
  await expect(drawer.getByRole('spinbutton', { name: 'Количество занятий', exact: true })).toHaveValue('5')
})

test('issue membership opens the existing form with the correct client selected', async ({ page }) => {
  await page.route('**/api/pricing-plans?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  await page.goto('/clients')
  await page.getByRole('button', { name: 'Нет абонемента · выдать' }).click()
  await page.getByRole('link', { name: '+ Выдать абонемент' }).click()
  await expect(page).toHaveURL(/\/memberships\/new\?clientId=client-b/)
  await expect(page.getByRole('dialog').locator('.ant-select-selection-item').first()).toHaveText('Борис Иванов · +79991234567')
})

test('client type filter and conversion preserve the client record', async ({ page }) => {
  const id = '00000000-0000-4000-8000-000000000011'
  let clientType = 'ONE_TIME'
  const filters: Array<string | null> = []
  await page.route('**/api/clients?*', route => {
    const type = new URL(route.request().url()).searchParams.get('clientType')
    filters.push(type)
    const rows = !type || type === clientType ? [{ ...client, id, clientType }] : []
    return route.fulfill({ json: rows, headers: { 'x-total-count': String(rows.length) } })
  })
  await page.route(`**/api/clients/${id}/convert-to-regular`, route => {
    expect(route.request().method()).toBe('PATCH')
    clientType = 'REGULAR'
    return route.fulfill({ json: { ...client, id, clientType } })
  })
  await page.goto('/clients')
  await expect(page.getByText('Разовый', { exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: 'Тип клиента' }).focus()
  await page.getByRole('combobox', { name: 'Тип клиента' }).press('ArrowDown')
  await page.locator('.ant-select-dropdown:visible').getByText('Разовые', { exact: true }).click()
  await expect.poll(() => filters.at(-1)).toBe('ONE_TIME')
  await openClientActions(page)
  await page.getByRole('button', { name: 'Сделать постоянным', exact: true }).click()
  await expect(page.getByText('Разовый', { exact: true })).not.toBeVisible()
  await page.getByRole('combobox', { name: 'Тип клиента' }).focus()
  await page.getByRole('combobox', { name: 'Тип клиента' }).press('ArrowDown')
  await page.locator('.ant-select-dropdown:visible').getByText('Постоянные', { exact: true }).click()
  await expect.poll(() => filters.at(-1)).toBe('REGULAR')
  await expect(page.getByRole('button', { name: 'Анна Орлова', exact: true })).toBeVisible()
})

test('creates and selects a regular rider with an optional level inside membership sale', async ({ page }) => {
  await page.route('**/api/pricing-plans?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  const posts: Record<string, unknown>[] = []
  await page.route('**/api/clients/quick', route => {
    const payload = route.request().postDataJSON()
    posts.push(payload)
    return route.fulfill({ status: 201, json: { id: '00000000-0000-4000-8000-000000000012', ...payload, clientType: 'REGULAR' } })
  })
  await page.goto('/memberships/new')
  await page.getByRole('combobox', { name: 'Клиент', exact: true }).fill('Новый всадник')
  await page.getByRole('button', { name: '+ Постоянный клиент', exact: true }).click()
  const create = page.getByRole('dialog', { name: 'Постоянный клиент', exact: true })
  await expect(create.getByRole('textbox', { name: 'ФИО', exact: true })).toHaveValue('Новый всадник')
  await expect(create).not.toHaveClass(/ant-zoom-(enter|appear)/)
  const level = create.getByRole('combobox', { name: /Уровень всадника/ })
  await level.focus(); await level.press('ArrowDown')
  await expect(page.locator('.ant-select-dropdown:visible').getByText('Начинающий', { exact: true })).toBeVisible()
  await level.press('Enter')
  await create.getByRole('button', { name: 'Создать и выбрать', exact: true }).click()
  await expect(create).not.toBeVisible()
  await expect(page.getByRole('dialog').locator('.ant-select-selection-item').first()).toContainText('Новый всадник')
  expect(posts).toEqual([{ name: 'Новый всадник', isOneTime: false, riderLevel: 'BEGINNER' }])
})

test('canonical ledger renders a signed decimal deposit charge with a standalone training', async ({ page }) => {
  await page.route('**/api/clients/client-a/membership-ledger?*', route => route.fulfill({ headers: { 'x-total-count': '1' }, json: [{
    id: 'canonical-charge', type: 'DEBIT', amount: 1250.75, signedAmount: '-1250.75', transactionType: 'penalty_cancellation', unit: 'RUB',
    reason: 'Штрафная отмена менее чем за 12 часов', createdAt: '2026-10-09T07:00Z',
    membership: { title: 'Депозит', pricingPlan: null }, lesson: { id: 'standalone', startTime: '2026-10-09T10:00Z', status: 'penalty_cancellation', service: { title: 'Выездка', name: 'Выездка' } },
  }] }))
  await page.goto('/clients'); await openClientActions(page); await page.getByRole('button', { name: 'История баланса', exact: true }).first().click()
  const modal = page.getByRole('dialog')
  await expect(modal.getByText('−1 250,75 ₽', { exact: true })).toBeVisible()
  await expect(modal.getByText('Штрафная отмена', { exact: true })).toBeVisible()
  await expect(modal.getByText('Депозит', { exact: true })).toBeVisible()
})

for (const width of [1280, 390]) {
  test(`balance, lazy ledger, signed changes and keyboard close at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 })
    let requests = 0
    await page.route('**/api/clients/client-a/membership-ledger?*', async route => {
      requests++
      await route.fulfill({ headers: { 'x-total-count': '2' }, json: [
        { id: 'op1', type: 'DEBIT', amount: 1, reason: 'Занятие завершено', createdAt: '2026-10-08T10:15:00Z',
          lesson: { id: 'lesson', startTime: '2026-10-08T09:00:00Z', status: 'COMPLETED', service: { title: 'Выездка' } }, membership: { pricingPlan: { name: 'Клубный' } } },
        { id: 'op2', type: 'CREDIT', amount: 8, reason: 'Выдача абонемента', createdAt: '2026-10-01T10:00:00Z', lesson: null, membership: { pricingPlan: null } },
      ] })
    })
    await page.goto('/clients')
    await page.getByRole('button', { name: /5 \/ 8 занятий/ }).click()
    await expect(page.getByText('5 / 8', { exact: true })).toBeVisible()
    const empty = page.getByRole('button', { name: 'Нет абонемента · выдать' })
    await empty.click()
    await expect(page.getByText('Нет активного абонемента')).toBeVisible()
    await expect(page.getByRole('link', { name: '+ Выдать абонемент' })).toHaveAttribute('href', '/memberships/new?clientId=client-b')
    expect(requests).toBe(0)
    await empty.press('Escape')
    await openClientActions(page)
    const trigger = page.getByRole('button', { name: 'История баланса', exact: true }).first()
    await trigger.click()
    const modal = page.getByRole('dialog')
    await expect(modal.getByText('−1', { exact: true })).toBeVisible()
    await expect(modal.getByText('+8', { exact: true })).toBeVisible()
    await expect(modal.getByText('Списание за тренировку', { exact: true })).toBeVisible()
    await expect(modal.getByText('Выездка', { exact: false })).toBeVisible()
    await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('.ant-modal-wrap')))).toBe(true)
    await page.screenshot({ path: `test-results/client-ledger-${width}.png`, fullPage: true })
    await page.keyboard.press('Escape')
    await expect(modal).not.toBeVisible()
    await expect(trigger).toBeFocused()
    await expect(page.getByRole('button', { name: 'Редактировать', exact: true }).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Удалить клиента', exact: true }).first()).toBeVisible()
  })
}

test('ledger loading, error recovery, empty state and client switching', async ({ page }) => {
  let release: (() => void) | undefined
  const gate = new Promise<void>(resolve => { release = resolve })
  let fail = true
  await page.route('**/api/clients/client-a/membership-ledger?*', async route => {
    await gate
    await route.fulfill(fail ? { status: 500, json: { message: 'История временно недоступна' } }
      : { json: [], headers: { 'x-total-count': '0' } })
  })
  await page.route('**/api/clients/client-b/membership-ledger?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  await page.goto('/clients')
  await openClientActions(page)
  await page.getByRole('button', { name: 'История баланса', exact: true }).first().click()
  await expect(page.getByRole('dialog').locator('.ant-spin-spinning')).toBeVisible()
  release?.()
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('Не удалось загрузить историю баланса')
  fail = false
  await page.getByRole('button', { name: 'Повторить' }).click()
  await expect(page.getByText('Операций по абонементам пока нет')).toBeVisible()
  await expect.poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('.ant-modal-wrap')))).toBe(true)
  await page.keyboard.press('Escape')
  await openClientActions(page, 1)
  await page.locator('.row-actions-menu:visible').getByRole('button', { name: 'История баланса', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('Борис Иванов')
  await expect(page.getByText('Операций по абонементам пока нет')).toBeVisible()
})
