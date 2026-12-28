import { test, expect, type Page } from './fixtures'

for (const width of [1440, 390]) test(`two cashboxes and monthly reconciliation at ${width}px`, async ({ page }) => {
  const state = await setup(page, 'OWNER')
  await page.setViewportSize({ width, height: 900 })
  await page.route('**/api/finance/summary?*', route => route.fulfill({ json: {
    balanceTotal: '6000', cashboxes: { mainBalance: '4000', boardingBalance: '2000' },
    monthlyActivity: { revenue: { main: '900', boarding: '500' }, balances: [
      { method: 'CASH', total: '6000', main: '4000', boarding: '2000' },
      { method: 'CARD', total: '0', main: '0', boarding: '0' },
      { method: 'BANK_ACCOUNT', total: '0', main: '0', boarding: '0' },
    ] }, totalRevenue: '0', totalExpenses: '0', operations: [],
  } }))
  const channels = ['MAIN', 'BOARDING'].flatMap(cashbox => ['CASH', 'CARD', 'BANK_ACCOUNT'].map(method =>
    ({ cashbox, method, closing: method === 'CASH' ? '2000.00' : '0.00' })))
  let saved: { id: string; createdAt: string; actorName: string; details: { balances: { cashbox: string; method: string; expected: string; actual: string }[] } } | null = null
  await page.route('**/api/finance/monthly-reconciliation?*', route => {
    const month = new URL(route.request().url()).searchParams.get('month')
    return route.fulfill({ json: { complete: month !== '10', balances: channels, membershipReserve: '2400',
      revenue: { main: '900', boarding: '500' }, expenses: [{ category: 'FEED', amount: '300' }], historical: null, reconciliation: saved } })
  })
  await page.route('**/api/finance/monthly-reconciliation', route => {
    const payload = route.request().postDataJSON()
    expect(payload.balances).toHaveLength(6)
    const id = '00000000-0000-4000-8000-000000000007'
    saved = { id, createdAt: '2026-10-09T09:00:00Z', actorName: 'qa@example.com',
      details: { balances: payload.balances.map((row: { cashbox: string; method: string; actual: number }) =>
        ({ ...row, actual: row.actual.toFixed(2), expected: channels.find(item => item.cashbox === row.cashbox && item.method === row.method)!.closing })) } }
    return route.fulfill({ status: 201, json: saved })
  })
  await page.route('**/api/finance/monthly-reconciliation/adjust', route => {
    expect(route.request().postDataJSON()).toMatchObject({ cashbox: 'MAIN', method: 'CASH', expected: '2000.00', reason: 'Учли размен' })
    channels[0].closing = '2010.00'
    return route.fulfill({ status: 201, json: { adjusted: true } })
  })
  await page.goto('/cash-desk')
  const overview = page.getByRole('region', { name: 'Остатки и выручка' })
  await expect(overview).toContainText(/4\s000,00/)
  await expect(overview).toContainText('900,00')
  await expect(overview).toContainText('500,00')
  await expect(page.getByRole('button', { name: 'Принять платёж', exact: true })).toHaveCount(0)
  await overview.getByRole('button', { name: 'Общий баланс клуба' }).click()
  const balances = page.getByRole('dialog', { name: 'Общий баланс клуба' })
  await expect(balances).toContainText(/6\s000,00/)
  await expect(balances).toContainText('Банковский терминал')
  await balances.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Добавить расход' }).click()
  const expense = page.getByRole('dialog', { name: 'Внесение расхода' })
  await expense.getByLabel('Сумма (руб.)').fill('300')
  await expense.getByRole('combobox', { name: 'Шаблон расхода' }).click()
  await page.getByText('Сено и корма', { exact: true }).click()
  await expense.getByRole('button', { name: 'Внести расход' }).click()
  await expect(expense).toBeHidden()
  expect(state.expensePosts[0]).toMatchObject({ amount: 300, category: 'FEED', description: 'Сено и корма', cashboxType: 'MAIN' })

  await page.getByRole('button', { name: 'Сверка остатков' }).click()
  const report = page.getByRole('dialog', { name: 'Сверка остатков' })
  await expect(report).toContainText(/2\s400,00/)
  await expect(report.getByRole('button', { name: 'Внести фактические остатки' })).toBeDisabled()
  await report.getByLabel('Месяц сверки').click()
  await page.getByTitle('2026-09', { exact: true }).click()
  await report.getByRole('button', { name: 'Внести фактические остатки' }).click()
  const counts = page.getByRole('dialog', { name: 'Фактические остатки на конец месяца' })
  for (const [index, input] of (await counts.getByRole('spinbutton').all()).entries()) {
    await input.fill(index === 0 ? '2010' : index === 3 ? '2000' : '0')
  }
  await counts.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(report).toContainText('qa@example.com')
  await report.getByRole('button', { name: 'Скорректировать', exact: true }).click()
  const correction = page.getByRole('dialog', { name: 'Корректировка остатка' })
  await correction.getByLabel('Причина корректировки').fill('Учли размен')
  await correction.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(correction).toBeHidden()
  await expect(report.getByRole('button', { name: 'Скорректировать', exact: true })).toHaveCount(0)
})

test('revoked cash desk session returns to login and OWNER can retry after rate limits', async ({ page }) => {
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded-session')) return
    sessionStorage.setItem('seeded-session', '1')
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.email', 'owner@example.test')
    localStorage.setItem('horsecrm.role', 'OWNER')
  })
  const owner = { email: 'owner@example.test', role: 'OWNER' }
  let loginLimited = true
  await page.route('**/api/auth/login', route => loginLimited
    ? route.fulfill({ status: 429, json: { message: 'ThrottlerException' } })
    : route.fulfill({ json: { access_token: 'cookie-session', user: owner },
      headers: { 'Set-Cookie': 'horsecrm-session=owner; HttpOnly; SameSite=Strict; Path=/' } }))
  await page.route('**/api/auth/refresh', route => route.fulfill({ status: 401, json: {} }))
  let permissionsLimited = true
  await page.route('**/api/settings/my-permissions*', async route => {
    if (!(await route.request().allHeaders()).cookie?.includes('horsecrm-session=owner')) {
      return route.fulfill({ status: 401, json: {} })
    }
    return permissionsLimited
      ? route.fulfill({ status: 429, json: { message: 'ThrottlerException' } })
      : route.fulfill({ json: { role: owner.role, modules: [{ module: 'CASHBOX', isEnabled: true, accessLevel: 'FULL' }] } })
  })
  await page.route('**/api/finance/summary?*', route => route.fulfill({ json: { operations: [], operationsCount: 0 } }))
  await page.route('**/api/finance/expenses?*', route => route.fulfill({ json: { data: [], total: 0 } }))

  const destination = '/cash-desk?period=month'
  await page.goto(destination)
  await expect(page).toHaveURL(url => url.pathname === '/login' && url.searchParams.get('to') === destination)
  expect(await page.evaluate(() => localStorage.getItem('horsecrm.access_token'))).toBeNull()
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Пароль').fill('test-password')
  const login = page.getByRole('button', { name: /Войти/ })
  await login.click()
  await expect(page.locator('.login-error')).toContainText('Слишком много запросов')
  await expect(login).toBeEnabled()
  loginLimited = false
  await login.click()

  await expect(page).toHaveURL(url => url.pathname === '/cash-desk' && url.searchParams.get('period') === 'month')
  const retry = page.getByRole('button', { name: 'Повторить', exact: true })
  await expect(retry).toBeVisible()
  await expect(page.getByText('Не удалось проверить права доступа')).toHaveCount(0)
  permissionsLimited = false
  await retry.click()
  await expect(page.getByRole('heading', { name: 'Касса', exact: true })).toBeVisible()
})

for (const width of [1440, 1280, 1024, 390]) test(`balances and turnover contain long money at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 })
  await setup(page)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const queries: URL[] = []
  await page.route('**/api/finance/summary?*', route => {
    queries.push(new URL(route.request().url()))
    return route.fulfill({ json: { balanceCash: '99999999.99', balanceCard: '1100000', balanceBankAccount: '150000', balanceTotal: '101249999.99',
      cashboxes: { mainBalance: '100000000', boardingBalance: '1249999.99' }, totalCash: '99999999.99', totalCard: '1100000', totalBankAccount: '150000', totalRevenue: '101249999.99', totalExpenses: '211610', operationsCount: 0, operations: [] } })
  })
  await page.route('**/api/cashbox/summary', route => route.fulfill({ json: { balanceCash: '99999999.99', balanceCard: '1100000', balanceBankAccount: '150000',
    monthlyActivity: { main: { net: '100000000.00', operationsCount: 1 }, boarding: { net: '1249999.99', operationsCount: 1 },
      bank: { opening: '1100000.00', net: '150000.00', transfers: '0.00' } },
  } }))
  await page.goto('/cash-desk')
  const cards = page.getByTestId('cash-metric-card')
  await expect(cards).toHaveCount(5)
  await expect(cards.first()).toContainText(/99\s999\s999,99/)
  await expect(cards.nth(1)).toContainText(/1\s100\s000,00/)
  await expect(page.getByTestId('header-cash')).toHaveText(await cards.first().locator('.ant-statistic-content').innerText())
  await expect(page.getByTestId('header-bank')).toHaveText(/150\s000,00/)
  const headerLinks = page.locator('.cashbox-header-link')
  const checkHeaderAlignment = async () => {
    await expect(headerLinks).toHaveCount(2)
    for (const link of await headerLinks.all()) {
      await expect(link.locator('strong')).toBeVisible()
      expect(await link.evaluate(element => {
        const [label, amount, count] = Array.from(element.querySelectorAll(':scope > span, :scope > strong')).map(child => {
          const range = document.createRange()
          range.selectNodeContents(child)
          return range.getBoundingClientRect()
        })
        const bounds = element.getBoundingClientRect()
        return {
          aligned: innerWidth < 768 || Math.abs(label.top - amount.top) < 1 && Math.abs(label.top - count.top) < 1,
          fits: bounds.left >= 0 && bounds.right <= innerWidth
            && [label, amount, count].every(text => text.left >= bounds.left && text.right <= bounds.right),
        }
      })).toEqual({ aligned: true, fits: true })
    }
  }
  await checkHeaderAlignment()
  const funds = page.locator('.cashbox-header-funds')
  await expect(funds).toContainText('Карта владельца')
  await expect(funds).toContainText('Расчётный счёт')
  const bounds = await funds.boundingBox()
  const mainBounds = await page.locator('.crm-main').boundingBox()
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(mainBounds!.y + 1)
  for (const label of ['Вчера', 'Текущая неделя', 'Текущий месяц', 'Текущая смена', 'Сегодня']) {
    await Promise.all([
      page.waitForResponse(response => new URL(response.url()).pathname.endsWith('/finance/summary') && response.ok()),
      page.getByText(label, { exact: true }).click(),
    ])
    await expect(page.getByRole('button', { name: 'Обновить', exact: true })).not.toHaveClass(/ant-btn-loading/)
    await expect(cards.first()).toContainText(/99\s999\s999,99/)
  }
  expect(queries.some(url => url.searchParams.get('shiftId') === '00000000-0000-4000-8000-000000000005')).toBe(true)
  for (const card of await cards.all()) {
    await card.scrollIntoViewIfNeeded()
    expect(await card.evaluate(element => {
      const content = element.querySelector('.ant-statistic-content')!
      const range = document.createRange(); range.selectNodeContents(content)
      const text = range.getBoundingClientRect(), bounds = element.getBoundingClientRect()
      return { fits: text.left >= bounds.left && text.right <= bounds.right, noClip: content.scrollWidth <= content.clientWidth + 1, nowrap: getComputedStyle(content).whiteSpace, numerals: getComputedStyle(content).fontVariantNumeric }
    })).toEqual({ fits: true, noClip: true, nowrap: 'nowrap', numerals: 'tabular-nums' })
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await cards.first().scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('cash-metrics.png'), animations: 'disabled' })
  if (width === 390) {
    await page.setViewportSize({ width: 320, height: 844 })
    await checkHeaderAlignment()
    await page.locator('.cash-desk-header').evaluate(header => header.setAttribute('dir', 'rtl'))
    await checkHeaderAlignment()
    await page.setViewportSize({ width: 640, height: 844 })
    await page.locator('.cash-desk-header').evaluate(header => { (header as HTMLElement).style.zoom = '2' })
    await checkHeaderAlignment()
  }
})

for (const width of [1440, 390]) test(`journal filters, empty state, retry and read only at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 844 })
  await setup(page, 'MANAGER')
  await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: { role: 'MANAGER', modules: [{ module: 'CASHBOX', isEnabled: true, accessLevel: 'READ_ONLY' }] } }))
  let fail = false
  const queries: URL[] = []
  await page.route('**/api/payments/shifts', route => route.fulfill({ json: [{ id: '00000000-0000-4000-8000-000000000007', openedAt: '2026-10-08T07:00:00Z', closedAt: '2026-10-08T17:00:00Z', cashier: { email: 'manager@test' } }] }))
  await page.route('**/api/finance/journal?*', route => {
    const url = new URL(route.request().url()); queries.push(url)
    if (fail) return route.fulfill({ status: 500, json: { message: 'Ошибка журнала' } })
    return route.fulfill({ json: { total: url.searchParams.has('search') ? 0 : 1, data: url.searchParams.has('search') ? [] : [{ id: 'expense:x', kind: 'EXPENSE', at: '2026-10-09T09:00:00Z', amount: '1500', method: 'CASH', description: 'Возврат за отмену', clientName: 'Анна Орлова' }] } })
  })
  await page.goto('/cash-desk')
  await expect(page.getByText('Возврат за отмену', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Принять платёж', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Добавить расход', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Закрыть смену', exact: true })).toBeDisabled()
  for (const [name, option] of [['Способ оплаты журнала', 'Карта владельца'], ['Тип операции', 'Расход']]) {
    await page.getByRole('combobox', { name, exact: true }).focus()
    await page.getByRole('combobox', { name, exact: true }).press('ArrowDown')
    await page.locator('.ant-select-dropdown:visible').getByText(option, { exact: true }).click()
  }
  await expect.poll(() => queries.at(-1)?.searchParams.get('paymentMethod')).toBe('CARD')
  await expect.poll(() => queries.at(-1)?.searchParams.get('operationType')).toBe('EXPENSE')
  const shiftFilter = page.getByRole('combobox', { name: 'Смена журнала', exact: true })
  await shiftFilter.focus(); await shiftFilter.press('ArrowDown')
  await page.locator('.ant-select-dropdown:visible').getByText(/manager@test/).click()
  await expect.poll(() => queries.at(-1)?.searchParams.get('shiftId')).toBe('00000000-0000-4000-8000-000000000007')
  const search = page.getByRole('combobox', { name: 'Поиск по клиенту или комментарию' })
  await search.fill('Нет клиента'); await search.press('Enter')
  await expect(page.getByText('По выбранным фильтрам операций нет', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Очистить поиск', exact: true }).click()
  await expect(search).toBeFocused()
  await expect(page.getByText('Возврат за отмену', { exact: true })).toBeVisible()
  fail = true
  await page.getByRole('button', { name: 'Обновить', exact: true }).click()
  await expect(page.getByText('Не удалось загрузить журнал', { exact: true })).toBeVisible()
  fail = false
  await page.getByRole('button', { name: 'Повторить', exact: true }).click()
  await expect(page.getByText('Возврат за отмену', { exact: true })).toBeVisible()
})

test('invalid journal shift UUID is never sent and can be cleared', async ({ page }) => {
  await setup(page)
  const requests: string[] = []
  await page.route('**/api/finance/journal?*', route => { requests.push(route.request().url()); return route.fulfill({ json: { data: [], total: 0 } }) })
  await page.goto('/cash-desk?journalShift=invalid')
  await expect(page.getByText('Некорректная смена', { exact: true })).toBeVisible()
  expect(requests).toHaveLength(0)
  await page.getByRole('button', { name: 'Сбросить смену' }).click()
  await expect.poll(() => requests.length).toBe(1)
  expect(new URL(requests[0]).searchParams.has('shiftId')).toBe(false)
})

for (const source of ['lesson', 'membership']) test(`payment list settles ${source} through cash drawer rather than generic status update`, async ({ page }) => {
  const state = await setup(page)
  const bookingId = '00000000-0000-4000-8000-000000000008'
  const membership = source === 'membership'
  const link = membership ? { membershipId: bookingId, membership: { id: bookingId, pricingPlan: { name: '8 занятий' } } }
    : { bookingId, booking: { id: bookingId, lesson: { service: { title: 'Тренировка' } } } }
  let patches = 0
  await page.route('**/api/clients?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  await page.route('**/api/payments?*', route => route.fulfill({ json: [{ ...link, id: '00000000-0000-4000-8000-000000000009', clientId: '00000000-0000-4000-8000-000000000001', amount: '1200.10', method: 'CASH', status: state.paid ? 'PAID' : 'PENDING',
    client: { id: '00000000-0000-4000-8000-000000000001', name: 'Анна Орлова' } }], headers: { 'x-total-count': '1' } }))
  await page.route('**/api/payments/00000000-0000-4000-8000-000000000009', route => { patches++; return route.fulfill({ json: {} }) })
  await page.route('**/api/clients/00000000-0000-4000-8000-000000000001', route => route.fulfill({ status: 404, json: { message: 'Не найден' } }))
  await page.route('**/api/payments/cash-desk/options/*', route => route.fulfill({ json: { bookings: membership ? [] : [{ id: bookingId, startTime: '2026-10-09T09:00:00Z', remainingAmount: '1200.10', lesson: { service: { title: 'Тренировка' } } }], memberships: membership ? [{ id: bookingId, type: 'fixed_lessons', status: 'active', title: '8 занятий', payments: [{ status: 'PENDING', amount: '1200.10' }] }] : [] } }))
  await page.goto('/payments')
  await page.getByRole('button', { name: 'Оплачено', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Принять оплату / Касса', exact: true })
  await expect(drawer.locator('.ant-form-item').first()).toContainText('Анна Орлова')
  await expect(drawer.getByRole('spinbutton', { name: 'Сумма чека, ₽' })).toHaveValue('1200.10')
  await drawer.getByRole('button', { name: 'Провести платёж', exact: true }).click()
  await expect(drawer).not.toBeVisible()
  expect(patches).toBe(0)
  expect(state.posts).toHaveLength(1)
  expect(state.posts[0][membership ? 'membershipId' : 'bookingId']).toBe(bookingId)
  await expect(page.getByRole('button', { name: 'Оплачено', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Снять отметку', exact: true })).toHaveCount(0)
})

test('cash audit overview capture', async ({ page }, info) => {
  await setup(page)
  await page.goto('/cash-desk')
  await expect(page.getByRole('region', { name: 'Остатки и выручка' })).toBeVisible()
  await expect(page.locator('.cash-desk-page .ant-spin-spinning')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath('cash-audit-after.png'), fullPage: true, animations: 'disabled' })
})

for (const width of [1440, 390]) test(`turnover date basis changes receipts and preserves balances at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 })
  await setup(page)
  const queries: URL[] = []
  let fail = false
  await page.route('**/api/finance/summary?*', route => {
    const url = new URL(route.request().url()); queries.push(url)
    if (fail) return route.fulfill({ status: 500, json: { message: 'Ошибка сводки' } })
    const cash = url.searchParams.get('dateBasis') === 'payment' ? '1200' : '0'
    return route.fulfill({ json: { balanceCash: '5000', balanceCard: '2000', balanceTotal: '7000', cashboxes: { mainBalance: '5000', boardingBalance: '2000' }, monthlyActivity: { revenue: { main: '900', boarding: '500' } }, totalCash: cash, totalCard: '0', totalRevenue: cash, totalExpenses: '0', operationsCount: 0, operations: [] } })
  })
  await page.goto('/cash-desk')
  const current = page.getByRole('region', { name: 'Остатки и выручка' })
  const turnover = page.locator('section[aria-labelledby="cash-turnover-title"]')
  await expect.poll(() => queries.at(-1)?.searchParams.get('dateBasis')).toBe('service')
  await expect(turnover.getByTestId('cash-metric-card').first()).toContainText('0,00')
  const before = await current.innerText()
  await page.getByText('По дате оплаты', { exact: true }).click()
  await expect.poll(() => queries.at(-1)?.searchParams.get('dateBasis')).toBe('payment')
  await expect(turnover.getByTestId('cash-metric-card').first()).toContainText(/1\s200,00/)
  await expect(current).toHaveText(before, { useInnerText: true })
  await page.reload()
  await expect(page.getByRole('radio', { name: 'По дате оплаты', exact: true })).toBeChecked()
  fail = true
  await page.getByRole('radio', { name: 'По дате услуги', exact: true }).focus()
  await page.getByRole('radio', { name: 'По дате услуги', exact: true }).press('Space')
  await expect(page.getByText('Не удалось загрузить кассу', { exact: true })).toBeVisible()
  fail = false
  await page.getByRole('button', { name: 'Повторить', exact: true }).click()
  await expect(turnover.getByTestId('cash-metric-card').first()).toContainText('0,00')
  await expect(current).toHaveText(before, { useInnerText: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await turnover.screenshot({ path: info.outputPath(`date-basis-${width}.png`), animations: 'disabled' })
})

async function setup(page: Page, role = 'ADMIN') {
  await page.clock.setFixedTime(new Date('2026-10-09T09:00:00Z'))
  await page.addInitScript(role => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.email', 'qa@example.com')
    localStorage.setItem('horsecrm.role', sessionStorage.getItem('qa.role') || role)
  }, role)
  const state = { posts: [] as Record<string, unknown>[], summaries: [] as string[], fail: false, paid: false, expenses: [] as Record<string, unknown>[], expensePosts: [] as Record<string, unknown>[], expenseFail: false }
  await page.route('**/api/finance/journal?*', route => route.fulfill({ json: { total: state.paid ? 1 : 0, data: state.paid ? [{ id: 'payment:test', kind: 'INCOME', at: '2026-10-09T09:00:00Z', amount: '1200.10', method: 'CASH', clientName: 'Анна Орлова', description: 'Индивидуальная тренировка', cashier: 'qa@example.com' }] : [] } }))
  await page.route(/\/api\/finance\/expenses(?:\/[^?]+)?(?:\?.*)?$/, route => {
    if (route.request().method() === 'POST') {
      const payload = route.request().postDataJSON()
      state.expensePosts.push(payload)
      if (state.expenseFail) return route.fulfill({ status: 500, json: { message: 'Не удалось сохранить расход' } })
      if (!state.expenses.some(row => row.requestId === payload.requestId)) state.expenses.push({ id: '00000000-0000-4000-8000-000000000006', ...payload, createdBy: { email: 'qa@example.com' } })
      return route.fulfill({ status: 201, json: state.expenses[0] })
    }
    if (route.request().method() === 'DELETE') { state.expenses = []; return route.fulfill({ json: {} }) }
    const query = new URL(route.request().url()).searchParams
    const rows = state.expenses.filter(row => (!query.get('paymentMethod') || row.paymentMethod === query.get('paymentMethod')) && (!query.get('category') || row.category === query.get('category')))
    return route.fulfill({ json: { data: rows, total: rows.length } })
  })
  await page.route('**/api/finance/summary?*', route => {
    state.summaries.push(route.request().url())
    const expense = state.expenses.reduce((sum, row) => sum + Number(row.amount), 0)
    return route.fulfill({ json: { totalCash: state.paid ? '1200.10' : '0', totalCard: '0', totalRevenue: state.paid ? '1200.10' : '0', balanceCash: 5000 - expense, balanceCard: 2000, cashboxes: { mainBalance: 5000 - expense, boardingBalance: 2000 }, totalExpenses: expense, totalExpensesCash: expense, totalExpensesCard: 0, netTotal: -expense, operationsCount: state.paid ? 1 : 0, operations: state.paid ? [{ id: '00000000-0000-4000-8000-000000000004', amount: '1200.10', cashChange: '799.90', method: 'CASH', client: { name: 'Анна Орлова' }, service: { title: 'Индивидуальная тренировка' }, cashier: { email: 'qa@example.com' }, paidAt: '2026-10-09T09:00:00Z' }] : [] } })
  })
  await page.route('**/api/clients?*', route => route.fulfill({ json: [{ id: '00000000-0000-4000-8000-000000000001', name: 'Анна Орлова', phone: '+79991234567' }], headers: { 'x-total-count': '1' } }))
  await page.route('**/api/services?*', route => route.fulfill({ json: [{ id: '00000000-0000-4000-8000-000000000003', title: 'Индивидуальная тренировка', price: '1200.10' }], headers: { 'x-total-count': '1' } }))
  await page.route('**/api/payments/cash-desk/options/*', route => route.fulfill({ json: { bookings: [], memberships: [] } }))
  await page.route('**/api/payments/shifts/current', route => route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000005', openedAt: '2026-10-09T07:00:00Z', startingCash: '1000' } }))
  await page.route('**/api/payments/summary?*', route => {
    state.summaries.push(route.request().url())
    return route.fulfill({ json: { totalCash: state.paid ? '1200.10' : '0', totalCard: '0', totalRevenue: state.paid ? '1200.10' : '0', operationsCount: state.paid ? 1 : 0, operations: state.paid ? [{ id: '00000000-0000-4000-8000-000000000004', amount: '1200.10', cashChange: '799.90', method: 'CASH', client: { name: 'Анна Орлова' }, service: { title: 'Индивидуальная тренировка' }, cashier: { email: 'qa@example.com' }, paidAt: '2026-10-09T09:00:00Z' }] : [] } })
  })
  await page.route('**/api/payments/cash-desk', route => {
    state.posts.push(route.request().postDataJSON())
    if (state.fail) return route.fulfill({ status: 500, json: { message: 'Ответ сервера потерян' } })
    state.paid = true
    return route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000004', cashChange: '799.90', method: state.posts.at(-1)?.method } })
  })
  return state
}
async function fillPayment(page: Page) {
  await page.getByRole('button', { name: 'Принять платёж', exact: true }).first().click()
  const modal = page.getByRole('dialog', { name: 'Принять оплату / Касса', exact: true })
  await modal.getByRole('combobox', { name: 'Клиент', exact: true }).fill('Анна')
  await expect(page.locator('.ant-select-dropdown:visible').getByText('Анна Орлова · +79991234567', { exact: true })).toBeVisible()
  await modal.getByRole('combobox', { name: 'Клиент', exact: true }).press('Enter')
  await modal.getByRole('combobox', { name: 'Услуга / занятие / абонемент', exact: true }).click()
  await expect(page.locator('.ant-select-dropdown:visible').getByText('Индивидуальная тренировка', { exact: true })).toBeVisible()
  await modal.getByRole('combobox', { name: 'Услуга / занятие / абонемент', exact: true }).press('Enter')
  return modal
}

for (const width of [1440, 390]) test(`owner can reconcile the archive without resetting the cash book at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  const state = await setup(page, 'OWNER')
  state.paid = true
  let archiveRequests = 0
  await page.route('**/api/cash/reconciliation', route => {
    archiveRequests++
    expect(route.request().method()).toBe('GET')
    return route.fulfill({ json: {
      lastReset: { createdAt: '2026-10-09T09:00:00Z', actorName: 'Владелец клуба' },
      archived: [{ cashbox: 'MAIN', method: 'CASH', income: '9000.00', expense: '2000.00', balance: '7000.00' }],
    } })
  })
  await page.goto('/cash-desk')
  const cash = page.getByRole('region', { name: 'Остатки и выручка' })
  await expect(cash).toContainText(/5\s000,00/)
  await expect(page.getByRole('button', { name: 'Очистить журнал кассы' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Сверка архива кассы' }).click()
  const dialog = page.getByRole('dialog', { name: 'Сверка архива кассы' })
  await dialog.getByRole('button', { name: 'Загрузить архивные остатки' }).click()
  await expect(dialog.getByText('Владелец клуба', { exact: false })).toBeVisible()
  await expect(dialog.getByText(/^7\s000,00\s₽$/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(cash).toContainText(/5\s000,00/)
  expect(archiveRequests).toBe(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('owner withdrawal retries same operation after uncertain failure and permits correcting insufficient amount', async ({ page }) => {
  await setup(page, 'OWNER')
  const posts: Record<string, unknown>[] = []
  let mode = 'invalid'
  await page.route('**/api/cash/withdraw', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { balance: '7000', reserve: '2000', available: '5000' } })
    posts.push(route.request().postDataJSON())
    return mode === 'invalid' ? route.fulfill({ status: 400, json: { message: 'Недостаточно наличных в кассе' } })
      : mode === 'failure' ? route.fulfill({ status: 500, json: { message: 'Ответ потерян' } })
      : route.fulfill({ json: { id: 'encashment' } })
  })
  await page.goto('/cash-desk')
  await page.getByRole('button', { name: 'Выдача владельцу', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Выдача владельцу' })
  const amount = dialog.getByRole('spinbutton', { name: 'Сумма выдачи, ₽' })
  await amount.fill('6000'); await dialog.getByRole('button', { name: 'Подтвердить выдачу' }).click()
  await expect(dialog.locator('.ant-alert-error')).toContainText('Недостаточно наличных')
  await expect(amount).toBeEnabled()
  mode = 'failure'; await amount.fill('1500'); await dialog.getByRole('button', { name: 'Подтвердить выдачу' }).click()
  await expect(dialog.locator('.ant-alert-error')).toContainText('Внутренняя ошибка сервера. Попробуйте позже')
  await expect(amount).toBeDisabled()
  mode = 'success'; await dialog.getByRole('button', { name: 'Подтвердить выдачу' }).click()
  await expect(dialog).not.toBeVisible()
  expect(posts[1]).toEqual(posts[2])
  expect(posts[1]).toMatchObject({ amount: 1500, cashboxType: 'MAIN', paymentMethod: 'CASH' })
})

test('Moscow month turnover starts at zero while cash on hand survives the rollover', async ({ page }) => {
  await setup(page)
  await page.clock.setFixedTime(new Date('2026-11-30T21:00:00Z'))
  await page.setViewportSize({ width: 390, height: 900 })
  const monthlyActivity = { main: { net: '0.00', operationsCount: 0, opening: '6900.00', income: '0.00', expense: '0.00', closing: '6900.00' }, boarding: { net: '0.00', operationsCount: 0 },
    bank: { opening: '4000.00', net: '0.00', transfers: '0.00' } }
  const balances = { balanceCash: '2900.00', balanceCard: '0.00', balanceBankAccount: '4000.00', balanceTotal: '6900.00', cashboxes: { mainBalance: '6900.00', boardingBalance: '0.00' }, monthlyActivity: { ...monthlyActivity, revenue: { main: '0.00', boarding: '0.00' } } }
  await page.route('**/api/cashbox/summary', route => route.fulfill({ json: balances }))
  await page.route('**/api/finance/summary?*', route => route.fulfill({ json: { ...balances,
    totalCash: '3000', totalCard: '4000', totalRevenue: '7000', totalExpenses: '100', operationsCount: 2, operations: [],
  } }))
  await page.goto('/cash-desk')
  const mainHeader = page.getByRole('link', { name: /Основная касса \(за месяц\)/ })
  await expect(mainHeader).toContainText(/0,00.*0 оп\./)
  await expect(page.getByRole('link', { name: /Касса постоя \(за месяц\)/ })).toContainText(/0,00.*0 оп\./)
  await expect(page.getByTestId('header-cash')).toContainText(/2\s900,00/)
  await expect(page.getByTestId('header-bank')).toContainText(/4\s000,00/)
  await page.getByRole('button', { name: /Расчётный счёт/ }).first().focus()
  await expect(page.getByRole('tooltip')).toContainText('Остаток с прошлых периодов + оборот за текущий месяц')
  await expect(page.getByRole('tooltip')).toContainText(/Остаток на начало месяца 4\s000,00/)
  await page.getByText('Вчера', { exact: true }).click()
  await expect(page.getByRole('region', { name: 'Остатки и выручка' })).toContainText(/6\s900,00/)
  await expect(page.getByTestId('header-cash')).toContainText(/2\s900,00/)
})

test('manager cannot see archive reconciliation or withdrawal controls', async ({ page }) => {
  await setup(page, 'MANAGER'); await page.goto('/cash-desk')
  await expect(page.getByRole('button', { name: 'Обновить', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Сверка архива кассы' })).not.toBeVisible()
  await expect(page.getByRole('button', { name: 'Выдача владельцу' })).not.toBeVisible()
})
for (const width of [1440, 390]) test(`expense 1500 reduces cash balance, filters and admin cancellation at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  const state = await setup(page)
  await page.goto('/cash-desk')
  const balance = page.getByRole('region', { name: 'Остатки и выручка' })
  await expect(balance).toContainText(/5\s*000,00/)
  await page.getByRole('button', { name: 'Добавить расход', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Внесение расхода', exact: true })
  await dialog.getByRole('button', { name: 'Внести расход', exact: true }).click()
  await expect(dialog).toContainText('Введите положительную сумму')
  expect(state.expensePosts).toHaveLength(0)
  await dialog.getByRole('spinbutton', { name: 'Сумма (руб.)', exact: true }).fill('1500')
  await dialog.getByRole('combobox', { name: 'Шаблон расхода', exact: true }).click()
  await expect(page.locator('.ant-select-dropdown:visible')).toContainText('Опилки')
  await page.screenshot({ path: `test-results/expense-form-${width}.png`, fullPage: true })
  await page.locator('.ant-select-dropdown:visible').getByText('Опилки', { exact: true }).click()
  await dialog.getByRole('textbox', { name: 'Примечание', exact: true }).fill('Закупка опилок')
  await dialog.getByRole('button', { name: 'Внести расход', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  await expect(page.getByText('Закупка опилок', { exact: true })).toBeVisible()
  await expect(balance).toContainText(/3\s*500,00/)
  expect(state.expensePosts).toHaveLength(1)
  expect(state.expensePosts[0]).toMatchObject({ amount: 1500, paymentMethod: 'CASH', category: 'BEDDING', description: 'Закупка опилок', date: '2026-10-09T12:00:00.000+03:00' })
  await page.getByRole('combobox', { name: 'Способ оплаты расходов' }).focus()
  await page.getByRole('combobox', { name: 'Способ оплаты расходов' }).press('ArrowDown')
  await page.locator('.ant-select-dropdown:visible').getByText('Карта владельца', { exact: true }).click()
  await expect(page.getByText('За выбранный период расходов нет', { exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: 'Способ оплаты расходов' }).focus()
  await page.getByRole('combobox', { name: 'Способ оплаты расходов' }).press('ArrowDown')
  await page.locator('.ant-select-dropdown:visible').getByText('Наличные', { exact: true }).click()
  await page.getByRole('combobox', { name: 'Категория расходов' }).click()
  await page.locator('.ant-select-dropdown:visible').getByText('Опилки', { exact: true }).click()
  await expect(page.getByText('Закупка опилок', { exact: true })).toBeVisible()
  await page.getByRole('combobox', { name: 'Категория расходов' }).press('Escape')
  await page.screenshot({ path: `test-results/expense-history-${width}.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await page.getByRole('button', { name: 'Удалить расход', exact: true }).click()
  const confirm = page.getByRole('dialog').filter({ hasText: 'Отменить расход?' })
  await expect(confirm.getByRole('button', { name: 'Сохранить запись' })).toBeFocused()
  await confirm.getByRole('button', { name: 'Отменить расход', exact: true }).click()
  await expect(balance).toContainText(/5\s*000,00/)
  await expect(page.getByText('Закупка опилок', { exact: true })).not.toBeVisible()
})
test('expense failure preserves payload for retry; manager cannot delete', async ({ page }) => {
  const state = await setup(page, 'MANAGER')
  await page.goto('/cash-desk')
  await page.getByRole('button', { name: 'Добавить расход', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Внесение расхода' })
  await dialog.getByRole('spinbutton', { name: 'Сумма (руб.)' }).fill('1500')
  await dialog.getByText('Карта владельца', { exact: true }).click()
  await dialog.getByRole('combobox', { name: 'Шаблон расхода' }).focus()
  await dialog.getByRole('combobox', { name: 'Шаблон расхода' }).press('ArrowDown')
  await dialog.getByRole('combobox', { name: 'Шаблон расхода' }).press('Enter')
  await dialog.getByRole('textbox', { name: 'Примечание' }).fill('Закупка сена')
  state.expenseFail = true
  await dialog.getByRole('button', { name: 'Внести расход', exact: true }).click()
  await expect(dialog.locator('.ant-alert-error')).toContainText('Внутренняя ошибка сервера. Попробуйте позже')
  await expect(dialog.getByRole('textbox', { name: 'Примечание' })).toHaveValue('Закупка сена')
  state.expenseFail = false
  await dialog.getByRole('button', { name: 'Внести расход', exact: true }).click()
  await expect(dialog).not.toBeVisible()
  expect(state.expensePosts[0]).toEqual(state.expensePosts[1])
  await expect(page.getByText('Закупка сена', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Удалить расход', exact: true })).not.toBeVisible()
})
for (const width of [1440, 390]) test(`cash payment and book refresh at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  const state = await setup(page)
  await page.goto('/payments')
  const modal = await fillPayment(page)
  await expect(modal.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true })).toHaveValue('1200.10')
  await expect(modal.getByRole('spinbutton', { name: 'Внесено клиентом, ₽', exact: true })).toHaveValue('1200.10')
  await expect(modal.getByRole('button', { name: 'Провести платёж', exact: true })).toBeEnabled()
  await modal.getByRole('spinbutton', { name: 'Внесено клиентом, ₽', exact: true }).fill('0')
  await modal.getByRole('button', { name: '+1000', exact: true }).click()
  await expect(modal.getByRole('button', { name: 'Провести платёж', exact: true })).toBeDisabled()
  await modal.getByRole('button', { name: '+1000', exact: true }).click()
  await expect(modal).toContainText('Сдача')
  await expect(modal).toContainText('799')
  await page.screenshot({ path: `test-results/cash-desk-${width}.png`, fullPage: true })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await modal.getByRole('button', { name: 'Провести платёж', exact: true }).click()
  await expect(modal).not.toBeVisible()
  await page.goto('/cash-desk')
  await expect(page.getByText('Анна Орлова', { exact: true })).toBeVisible()
  expect(state.posts).toHaveLength(1)
  expect(state.posts[0]).toMatchObject({ clientId: '00000000-0000-4000-8000-000000000001', amount: 1200.1, cashGiven: 2000, method: 'CASH', serviceId: '00000000-0000-4000-8000-000000000003' })
  await page.getByText('Текущая неделя', { exact: true }).click()
  await expect.poll(() => new URL(state.summaries.at(-1)!).searchParams.get('from')).toBe('2026-10-05T00:00:00.000+03:00')
})
test('uncertain response preserves payload and operation key on retry', async ({ page }) => {
  const state = await setup(page)
  await page.goto('/payments')
  const modal = await fillPayment(page)
  await modal.getByRole('button', { name: 'Без сдачи', exact: true }).click()
  state.fail = true
  await modal.getByRole('button', { name: 'Провести платёж', exact: true }).click()
  await expect(modal.getByRole('alert')).toContainText('Внутренняя ошибка сервера. Попробуйте позже')
  await expect(modal.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true })).toBeDisabled()
  state.fail = false
  await modal.getByRole('button', { name: 'Провести платёж', exact: true }).click()
  await expect(modal).not.toBeVisible()
  expect(state.posts).toHaveLength(2)
  expect(state.posts[0]).toEqual(state.posts[1])
})
test('terminal skips cash input and trainer cannot access cash desk', async ({ page }) => {
  const state = await setup(page)
  await page.route('**/api/settings/payment-methods', route => route.fulfill({ json: {
    enableCash: true, enableCardTransfer: false, enableTerminal: true, terminalAcquiringPercent: 1.8, enableBankAccount: false,
  } }))
  await page.route('**/api/finance/journal?*', route => route.fulfill({ json: {
    total: state.paid ? 1 : 0, data: state.paid ? [{ id: 'payment:terminal', kind: 'INCOME', at: '2026-10-09T09:00:00Z',
      amount: '2000.00', method: 'TERMINAL', acquiringFee: '36.00', netAmount: '1964.00',
      clientName: 'Анна Орлова', description: 'Индивидуальная тренировка', cashier: 'qa@example.com' }] : [],
  } }))
  await page.goto('/payments')
  const modal = await fillPayment(page)
  await modal.getByRole('combobox', { name: 'Способ оплаты' }).press('ArrowDown')
  const methods = page.locator('.ant-select-dropdown:visible')
  await expect(methods.getByText('Перевод на карту владельца')).toHaveCount(0)
  await expect(methods.getByText('Расчётный счёт')).toHaveCount(0)
  await methods.getByText('Банковский терминал', { exact: true }).click()
  await expect(modal.getByRole('spinbutton', { name: 'Внесено клиентом, ₽', exact: true })).not.toBeVisible()
  await modal.getByRole('spinbutton', { name: 'Сумма чека, ₽' }).fill('2000')
  await modal.getByRole('button', { name: 'Провести платёж', exact: true }).click()
  await expect(modal).not.toBeVisible()
  await page.goto('/cash-desk')
  expect(state.posts[0].method).toBe('TERMINAL')
  expect(state.posts[0].cashGiven).toBeUndefined()
  await expect(page.getByText(/Комиссия 36,00.*на р\/с 1\s964,00/)).toBeVisible()
  await page.evaluate(() => sessionStorage.setItem('qa.role', 'TRAINER'))
  await page.reload()
  await expect(page).toHaveURL(/\/trainer$/)
  await expect(page.getByRole('heading', { name: 'Расписание клуба' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Принять платёж', exact: true })).not.toBeVisible()
})
test('custom date picker uses Russian calendar and Moscow date boundaries', async ({ page }) => {
  const state = await setup(page)
  await page.goto('/cash-desk')
  await page.getByText('Выбрать даты', { exact: true }).click()
  const inputs = page.locator('.cash-desk-filters .ant-picker-input input')
  await inputs.first().click()
  await expect(page.locator('.ant-picker-dropdown:visible')).toContainText(/окт/i)
  await inputs.first().fill('01.10.2026')
  await inputs.first().press('Tab')
  await inputs.last().fill('09.10.2026')
  await inputs.last().press('Enter')
  await expect.poll(() => new URL(state.summaries.at(-1)!).searchParams.get('from')).toBe('2026-10-01T00:00:00.000+03:00')
  expect(new URL(state.summaries.at(-1)!).searchParams.get('to')).toBe('2026-10-10T00:00:00.000+03:00')
})

for (const width of [1440, 390]) test(`quick client creation preserves payment and selects new client at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 900 })
  const state = await setup(page)
  const clientPosts: Record<string, unknown>[] = []
  await page.route('**/api/clients/quick', route => {
    clientPosts.push(route.request().postDataJSON())
    return route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000002', name: 'Мария', phone: '+79995554433' } })
  })
  await page.goto('/payments')
  const payment = await fillPayment(page)
  await payment.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true }).fill('1450.50')
  await payment.getByRole('spinbutton', { name: 'Внесено клиентом, ₽', exact: true }).fill('2000')
  await payment.getByRole('textbox', { name: 'Комментарий', exact: true }).fill('Сохранить заметку')
  await payment.getByRole('combobox', { name: 'Клиент', exact: true }).focus()
  await payment.getByRole('combobox', { name: 'Клиент', exact: true }).press('ArrowDown')
  await page.getByRole('button', { name: '⚡ Разовый гость', exact: true }).click()
  const create = page.getByRole('dialog', { name: 'Разовый гость', exact: true })
  await expect(create).toBeVisible()
  await create.getByRole('textbox', { name: 'Имя', exact: true }).fill('Черновик')
  await expect(create).not.toHaveClass(/ant-zoom-(enter|appear)/)
  await create.getByRole('textbox', { name: 'Имя', exact: true }).press('Escape')
  await expect(create).not.toBeVisible()
  await expect(payment).toBeVisible()
  await expect(payment.getByRole('combobox', { name: 'Клиент', exact: true })).toBeFocused()
  await expect(payment).toContainText('Анна Орлова')
  await expect(payment.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true })).toHaveValue('1450.50')
  await expect(payment.getByRole('spinbutton', { name: 'Внесено клиентом, ₽', exact: true })).toHaveValue('2000.00')
  expect(clientPosts).toHaveLength(0)
  await page.route('**/api/clients?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  const searchResponse = page.waitForResponse(response => response.url().includes('/api/clients?') && new URL(response.url()).searchParams.get('q') === 'Мария')
  await payment.getByRole('combobox', { name: 'Клиент', exact: true }).fill('Мария')
  await searchResponse
  // The selected client remains pinned even when the new search returns no rows.
  await expect(page.locator('.ant-select-dropdown:visible')).toContainText('Анна Орлова')
  await page.screenshot({ path: `test-results/quick-client-dropdown-${width}.png`, fullPage: true, animations: 'disabled' })
  await page.getByRole('button', { name: '⚡ Разовый гость', exact: true }).click()
  await expect(create.getByRole('textbox', { name: 'Имя', exact: true })).toHaveValue('Мария')
  await create.getByRole('textbox', { name: 'Телефон', exact: true }).fill('+79995554433')
  await expect(create.getByRole('textbox', { name: 'Телефон', exact: true })).toBeFocused()
  await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0)
  await expect(create).not.toHaveClass(/ant-zoom-enter/)
  await page.screenshot({ path: `test-results/quick-client-${width}.png`, fullPage: true })
  await create.getByRole('button', { name: 'Создать и выбрать', exact: true }).click()
  await expect(create).not.toBeVisible()
  await expect(payment).toContainText('Мария · +79995554433')
  await expect(payment).toContainText('Индивидуальная тренировка')
  await expect(payment.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true })).toHaveValue('1450.50')
  await expect(payment.getByRole('spinbutton', { name: 'Внесено клиентом, ₽', exact: true })).toHaveValue('2000.00')
  await expect(payment.getByRole('textbox', { name: 'Комментарий', exact: true })).toHaveValue('Сохранить заметку')
  await expect(payment.getByRole('combobox', { name: 'Клиент', exact: true })).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await payment.getByRole('button', { name: 'Провести платёж', exact: true }).click()
  expect(clientPosts).toEqual([{ name: 'Мария', phone: '+79995554433', isOneTime: true }])
  await expect(payment).not.toBeVisible()
  expect(state.posts[0]).toMatchObject({ clientId: '00000000-0000-4000-8000-000000000002', serviceId: '00000000-0000-4000-8000-000000000003', amount: 1450.5, cashGiven: 2000, method: 'CASH', notes: 'Сохранить заметку' })
})

test('quick client phone prefill, validation, failure and cancel retain noncash payment', async ({ page }) => {
  await setup(page)
  const posts: Record<string, unknown>[] = []
  await page.route('**/api/clients/quick', async route => {
    posts.push(route.request().postDataJSON())
    await route.fulfill({ status: 409, json: { message: 'Клиент с таким телефоном уже существует' } })
  })
  await page.goto('/payments')
  const payment = await fillPayment(page)
  await payment.getByRole('combobox', { name: 'Способ оплаты' }).press('ArrowDown')
  await page.locator('.ant-select-dropdown:visible').getByText('Перевод на карту владельца', { exact: true }).click()
  await payment.getByRole('combobox', { name: 'Клиент', exact: true }).fill('+7 (999) 555-44-33')
  await page.getByRole('button', { name: '⚡ Разовый гость', exact: true }).click()
  const create = page.getByRole('dialog', { name: 'Разовый гость', exact: true })
  await expect(create.getByRole('textbox', { name: 'Телефон', exact: true })).toHaveValue('+7 (999) 555-44-33')
  await create.getByRole('button', { name: 'Создать и выбрать', exact: true }).click()
  await expect(create).toContainText('Введите имя клиента')
  expect(posts).toHaveLength(0)
  await create.getByRole('textbox', { name: 'Имя', exact: true }).fill('Ольга')
  await create.getByRole('button', { name: 'Создать и выбрать', exact: true }).click()
  await expect(create.getByRole('alert')).toContainText('Клиент с таким телефоном уже существует')
  await expect(create.getByRole('textbox', { name: 'Имя', exact: true })).toHaveValue('Ольга')
  await create.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(payment).toBeVisible()
  await expect(payment).toContainText('Анна Орлова')
  await expect(payment.getByRole('spinbutton', { name: 'Сумма чека, ₽', exact: true })).toHaveValue('1200.10')
  await expect(payment.getByRole('spinbutton', { name: 'Внесено клиентом, ₽', exact: true })).not.toBeVisible()
  await expect(payment.getByRole('button', { name: 'Провести платёж', exact: true })).toBeEnabled()
})

test('payment settings preserve at least one enabled method and save terminal acquiring', async ({ page }) => {
  await setup(page)
  let settings = { enableCash: true, enableCardTransfer: true, enableTerminal: false, enableBankAccount: false, terminalAcquiringPercent: 0 }
  await page.route('**/api/settings/payment-methods', route => {
    if (route.request().method() === 'PATCH') settings = route.request().postDataJSON()
    return route.fulfill({ json: settings })
  })
  await page.goto('/settings?tab=payment-methods')
  const cash = page.getByRole('switch', { name: 'Наличные', exact: true })
  const card = page.getByRole('switch', { name: 'Перевод на карту владельца' })
  const terminal = page.getByRole('switch', { name: 'Банковский терминал' })
  const percent = page.getByRole('spinbutton', { name: 'Процент эквайринга банка, %' })
  await expect(percent).toHaveCount(0)
  await card.click()
  await expect(cash).toBeDisabled()
  await terminal.click()
  await cash.click()
  await expect(terminal).toBeDisabled()
  await percent.fill('1,8')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect.poll(() => settings).toEqual({ enableCash: false, enableCardTransfer: false, enableTerminal: true, enableBankAccount: false, terminalAcquiringPercent: 1.8 })
  await page.reload()
  await expect(terminal).toBeChecked()
  await expect(percent).toHaveValue('1,80')
})

test('cash expense can be marked as a prior-period expense at creation and editing', async ({ page }) => {
  await setup(page)
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00+03:00'))
  const id = '33333333-3333-4333-8333-333333333333'
  const row = { id, amount: '108000', category: 'OTHER', paymentMethod: 'CASH', date: '2026-12-01T08:00:00Z',
    description: 'Забытый расход за ноябрь', createdBy: { email: 'admin@test.local' }, isPriorPeriodExpense: false }
  await page.route('**/api/finance/expenses?*', route => route.fulfill({ json: { data: [row], total: 1 } }))
  await page.route('**/api/finance/expenses', route => {
    expect(route.request().postDataJSON()).toMatchObject({ isPriorPeriodExpense: true, amount: 108000 })
    return route.fulfill({ json: row })
  })
  await page.route('**/api/finance/expenses/' + id, route => {
    expect(route.request().method()).toBe('PATCH')
    expect(route.request().postDataJSON()).toMatchObject({ isPriorPeriodExpense: true })
    row.isPriorPeriodExpense = true
    return route.fulfill({ json: row })
  })
  await page.goto('/cash-desk')
  await page.getByRole('button', { name: 'Добавить расход', exact: true }).click()
  const create = page.getByRole('dialog', { name: 'Внесение расхода' })
  const prior = 'Расход закрытого периода (за прошлый месяц)'
  await create.getByRole('spinbutton', { name: 'Сумма (руб.)' }).fill('108000')
  await create.getByRole('combobox', { name: 'Шаблон расхода' }).click()
  await page.locator('.ant-select-dropdown:visible').getByText('Прочее', { exact: true }).click()
  await create.getByRole('textbox', { name: 'Примечание' }).fill(row.description)
  await create.getByRole('checkbox', { name: prior }).check()
  await create.getByRole('button', { name: 'Внести расход', exact: true }).click()
  await expect(create).toHaveCount(0)

  await page.getByRole('button', { name: 'Изменить', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Редактирование расхода' })
  await expect(edit.getByRole('checkbox', { name: prior })).not.toBeChecked()
  await edit.getByRole('checkbox', { name: prior }).check()
  await edit.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByText('Расход закрытого периода', { exact: true })).toBeVisible()
})

// Cash V2: separate balance detail uses server-provided per-cashbox channels.
for (const width of [1440, 390]) test(`individual cashbox breakdown stays separate at ${width}px`, async ({ page }) => {
  await setup(page, 'OWNER')
  await page.setViewportSize({ width, height: 900 })
  const balances = [
    { method: 'CASH', main: '36000', boarding: '18000', total: '54000' },
    { method: 'CARD', main: '28450', boarding: '10800', total: '39250' },
    { method: 'BANK_ACCOUNT', main: '14000', boarding: '4000', total: '18000' },
    { method: 'UNSPECIFIED', main: '0', boarding: '0', total: '0' },
  ]
  const monthlyActivity = { revenue: { main: '184500', boarding: '96000' }, balances,
    main: { net: '184500', operationsCount: 48 }, boarding: { net: '96000', operationsCount: 14 },
    bank: { opening: '16000', net: '2000', transfers: '0' } }
  const summary = { cashboxes: { mainBalance: '78450', boardingBalance: '32800' }, balanceTotal: '111250',
    balanceCash: '54000', balanceCard: '39250', balanceBankAccount: '18000', monthlyActivity,
    totalCash: '12500', totalCard: '8300', totalBankAccount: '2000', totalRevenue: '22800',
    totalExpenses: '4200', totalExpensesCash: '2400', totalExpensesCard: '1800', operations: [], operationsCount: 6 }
  await page.route('**/api/finance/summary?*', r => r.fulfill({ json: summary }))
  await page.route('**/api/cashbox/summary', r => r.fulfill({ json: summary }))
  const entries = [
    ['09:12', 'INCOME', 'Анна Волкова', 'Абонемент, 4 занятия', '6000', 'CARD'],
    ['10:07', 'INCOME', 'Игорь Белов', 'Оплата постоя', '12500', 'CASH'],
    ['11:20', 'EXPENSE', null, 'Покупка опилок', '2400', 'CASH'],
    ['12:36', 'INCOME', 'Денис Ковалёв', 'Разовое занятие', '2300', 'CARD'],
    ['14:05', 'EXPENSE', null, 'Ветеринарные препараты', '1800', 'BANK_ACCOUNT'],
    ['15:27', 'INCOME', 'Полина Котова', 'Оплата постоя', '2000', 'BANK_ACCOUNT'],
  ] as const
  const journal = entries.map((row, i) => ({ id: `payment:00000000-0000-4000-8000-${String(10+i).padStart(12,'0')}`, at: `2026-10-09T${row[0]}:00+03:00`,
    kind: row[1], clientName: row[2], description: row[3], amount: row[4], method: row[5], cashier: i % 2 ? 'Ольга Соколова' : 'Мария Иванова' }))
  await page.route('**/api/finance/journal?*', r => r.fulfill({ json: { data: journal, total: journal.length } }))
  await page.route('**/api/payments/shifts', r => r.fulfill({ json: [] }))
  await page.goto('/cash-desk')
  await expect(page.getByRole('region', { name: 'Остатки и выручка' })).toContainText(/78\s450,00/)
  await expect(page.locator('#cash-journal')).toContainText('Анна Волкова')
  if (width < 768) {
    const menu = await page.getByRole('button', { name: 'Открыть меню навигации' }).boundingBox()
    const balanceHeader = await page.locator('.cash-desk-header').boundingBox()
    expect(menu!.y + menu!.height).toBeLessThanOrEqual(balanceHeader!.y)
  }
  await page.screenshot({ path: `test-results/cash-v2-overview-${width}.png`, animations: 'disabled' })
  for (const [title, total, cash, card, bank, revenue, other] of [
    ['Касса клуба', /78\s450,00/, /36\s000,00/, /28\s450,00/, /14\s000,00/, /184\s500,00/, /32\s800,00/],
    ['Касса постоя', /32\s800,00/, /18\s000,00/, /10\s800,00/, /4\s000,00/, /96\s000,00/, /78\s450,00/],
  ] as const) {
    await page.getByRole('button', { name: `Расшифровка: ${title}`, exact: true }).click()
    const detail = page.getByRole('dialog', { name: title, exact: true })
    await expect(detail.locator('.cash-v2-detail-hero')).toContainText(total)
    for (const [label, value] of [['Наличные', cash], ['Карта владельца', card], ['Расчётный счёт', bank]] as const) {
      await expect(detail.locator('.cash-v2-channel').filter({ hasText: label })).toContainText(value)
    }
    await expect(detail.locator('.cash-v2-terminal')).toContainText('Учтён в расчётном счёте')
    await expect(detail.locator('.cash-v2-terminal').locator('strong')).toHaveCount(0)
    await expect(detail.locator('.cash-v2-detail-revenue')).toContainText(revenue)
    await expect(detail).not.toContainText(other)
    await page.screenshot({ path: `test-results/cash-v2-detail-${title === 'Касса клуба' ? 'main' : 'boarding'}-${width}.png`, animations: 'disabled' })
    await detail.getByRole('button', { name: 'Закрыть', exact: true }).click()
    await expect(detail).toBeHidden()
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('cashbox breakdown never guesses unavailable channels or leaks the other cashbox', async ({ page }) => {
  await setup(page)
  await page.route('**/api/finance/summary?*', r => r.fulfill({ json: {
    cashboxes: { mainBalance: '123', boardingBalance: '456' }, balanceTotal: '579', totalCash: '0', totalCard: '0', totalRevenue: '0', totalExpenses: '0', operations: [],
  } }))
  await page.goto('/cash-desk')
  await page.getByRole('button', { name: 'Расшифровка: Касса клуба', exact: true }).focus()
  await page.keyboard.press('Enter')
  const detail = page.getByRole('dialog', { name: 'Касса клуба', exact: true })
  await expect(detail.locator('.cash-v2-detail-hero')).toContainText('123,00')
  await expect(detail).toContainText('Разбивка остатков недоступна')
  await expect(detail).not.toContainText('456,00')
  await expect(detail.locator('.cash-v2-channel')).toHaveCount(0)
})

test('cashbox details keep missing and unspecified channels distinct', async ({ page }) => {
  await setup(page)
  await page.route('**/api/finance/summary?*', r => r.fulfill({ json: {
    cashboxes: { mainBalance: '123', boardingBalance: '456' }, balanceTotal: '579', totalCash: '0', totalCard: '0', totalRevenue: '0', totalExpenses: '0', operations: [],
    monthlyActivity: { balances: [
      { method: 'CASH', main: '123', boarding: '200', total: '323' },
      { method: 'CARD', main: null, boarding: '100', total: '100' },
      { method: 'BANK_ACCOUNT', boarding: '150', total: '150' },
      { method: 'UNSPECIFIED', main: '0', boarding: '6', total: '6' },
    ] },
  } }))
  await page.goto('/cash-desk')
  await page.getByRole('button', { name: 'Расшифровка: Касса клуба', exact: true }).click()
  const main = page.getByRole('dialog', { name: 'Касса клуба', exact: true })
  for (const label of ['Карта владельца', 'Расчётный счёт']) {
    await expect(main.locator('.cash-v2-channel').filter({ hasText: label }).locator('strong')).toHaveText('—')
  }
  await expect(main.getByText('Не указан', { exact: true })).toHaveCount(0)
  await main.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await page.getByRole('button', { name: 'Расшифровка: Касса постоя', exact: true }).click()
  const boarding = page.getByRole('dialog', { name: 'Касса постоя', exact: true })
  await expect(boarding.locator('.cash-v2-channel').filter({ hasText: 'Не указан' })).toContainText('6,00')
})

for (const width of [1440, 390]) test(`header cashboxes navigate into their own cash detail at ${width}px`, async ({ page }) => {
  await setup(page, 'MANAGER')
  await page.setViewportSize({ width, height: 900 })
  const summary = {
    cashboxes: { mainBalance: '4000', boardingBalance: '2000' }, balanceTotal: '6000',
    totalCash: '6000', totalCard: '0', totalRevenue: '3000', totalExpenses: '0', operations: [],
    monthlyActivity: {
      main: { net: '1500', operationsCount: 3 }, boarding: { net: '2000', operationsCount: 2 },
      balances: [{ method: 'CASH', total: '6000', main: '4000', boarding: '2000' }],
      revenue: { main: '1500', boarding: '2000' },
    },
  }
  await page.route('**/api/cashbox/summary', route => route.fulfill({ json: summary }))
  await page.route('**/api/finance/summary?*', route => route.fulfill({ json: summary }))
  await page.route('**/api/payments?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  await page.goto('/payments')
  const boardingLink = page.locator('.cashbox-header-link').nth(1)
  await boardingLink.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/\/cash-desk\?period=month&cashboxDetail=BOARDING$/)
  const boarding = page.getByRole('dialog', { name: 'Касса постоя', exact: true })
  await expect(boarding.locator('.cash-v2-detail-hero')).toContainText(/2\s000,00/)
  await expect(boarding).not.toContainText(/4\s000,00/)
  await boarding.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await expect(boarding).toBeHidden()
  await expect(page).toHaveURL(/\/cash-desk\?period=month$/)
  await page.locator('.cashbox-header-link').first().click()
  await expect(page).toHaveURL(/\/cash-desk\?period=month&cashboxDetail=MAIN$/)
  const main = page.getByRole('dialog', { name: 'Касса клуба', exact: true })
  await expect(main.locator('.cash-v2-detail-hero')).toContainText(/4\s000,00/)
  await expect(main).not.toContainText(/2\s000,00/)
  await main.getByRole('button', { name: 'Закрыть', exact: true }).click()
  await expect(main).toBeHidden()
  await expect(page).toHaveURL(/\/cash-desk\?period=month$/)
})
