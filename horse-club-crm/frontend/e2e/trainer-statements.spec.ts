import { test, expect } from './fixtures'

const id = '11111111-1111-4111-8111-111111111111'

test('trainer salary splits across cashboxes and previews the oldest months first', async ({ page }) => {
  const trainerId = '21111111-1111-4111-8111-111111111111'
  const revision = 'a'.repeat(64)
  await page.clock.setFixedTime(new Date('2026-12-17T09:00:00Z'))
  await page.addInitScript(() => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.role', 'OWNER')
    localStorage.setItem('horsecrm.email', 'owner@test.local')
  })
  const statement = {
    id, type: 'FINAL_SALARY', status: 'APPROVED', trainer: { id: trainerId, name: 'Анна Иванова' },
    periodStart: '2026-12-01', periodEnd: '2026-12-31', lessonBreakdown: [], lessonsCount: 1,
    nominalBase: '1000', accrued: '1000', advanceDeducted: '0', totalAmount: '1000', remainingAmount: '1000',
  }
  await page.route('**/api/payroll/calculate?*', route => route.fulfill({ json: { data: [], total: 0 } }))
  await page.route('**/api/payroll/calculations?*', route => route.fulfill({ json: { data: [], total: 0 } }))
  await page.route('**/api/payroll/statements?*', route => route.fulfill({ json: [statement] }))
  await page.route(`**/api/payroll/trainers/${trainerId}/settlement`, route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { revision,
      periods: [{ month: '2026-11', amount: '1000.00' }, { month: '2026-12', amount: '1000.00' }] } })
    expect(route.request().postDataJSON()).toMatchObject({ revision, sources: [
      { cashboxType: 'MAIN', paymentMethod: 'CASH', amount: 1000 },
      { cashboxType: 'BOARDING', paymentMethod: 'CASH', amount: 500 },
    ] })
    statement.remainingAmount = '500'
    return route.fulfill({ status: 201, json: { total: '1500.00' } })
  })
  await page.goto('/staff?tab=payroll&from=2026-12-01&to=2026-12-31&payoutType=FINAL_SALARY')
  await page.getByRole('button', { name: 'Выплатить', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Выплата зарплаты · Анна Иванова' })
  await expect(drawer).toContainText(/2\s000,00/)
  await drawer.getByRole('spinbutton').fill('1000')
  await drawer.getByRole('button', { name: 'Добавить источник' }).click()
  await drawer.getByRole('spinbutton').nth(1).fill('500')
  await expect(drawer).toContainText(/11\.2026 · 1\s000,00/)
  await expect(drawer).toContainText('12.2026 · 500,00')
  await drawer.getByRole('button', { name: 'Выплатить', exact: true }).click()
  await expect(drawer).toBeHidden()
  await expect(page.getByText('500,00 руб.', { exact: true })).toBeVisible()
})

test('owner approves a saved trainer draft and pays it after month close', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T09:00:00Z'))
  await page.addInitScript(() => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.role', 'OWNER')
    localStorage.setItem('horsecrm.email', 'owner@test.local')
  })
  await page.route('**/api/finance/closed-periods', route => route.fulfill({ json: [{ from: '0001-01-01', to: '2026-12-01' }] }))
  const statement = {
    id, type: 'FINAL_SALARY', status: 'DRAFT', trainer: { name: 'Анна Иванова' },
    periodStart: '2026-11-01', periodEnd: '2026-11-30', lessonBreakdown: [], lessonsCount: 1,
    nominalBase: '1000', accrued: '300', advanceDeducted: '0', totalAmount: '300', accrualMonthClosed: true,
  }
  await page.route('**/api/payroll/statements?*', route => route.fulfill({ json: [statement] }))
  await page.route(`**/api/payroll/statements/${id}/approve`, route => {
    statement.status = 'APPROVED'
    return route.fulfill({ json: statement })
  })
  await page.route(`**/api/payroll/statements/${id}/pay`, route => {
    expect(statement.status).toBe('APPROVED')
    statement.status = 'PAID'
    return route.fulfill({ json: statement })
  })
  await page.goto('/staff?tab=trainers&from=2026-11-01&to=2026-11-30')
  await page.getByRole('button', { name: 'Утвердить', exact: true }).click()
  const approval = page.getByRole('dialog', { name: 'Утвердить ведомость?' })
  await expect(approval.getByText('Ведомость будет утверждена на сохранённую сумму.', { exact: false })).toBeVisible()
  await approval.getByRole('button', { name: 'Утвердить', exact: true }).click()
  await page.getByRole('button', { name: 'Выплатить из основной кассы' }).click()
  const payout = page.getByRole('dialog', { name: 'Выплатить из основной кассы?' })
  await expect(payout).toContainText('01.12.2026 как расход прошлого периода')
  await payout.getByRole('button', { name: 'Выплатить', exact: true }).click()
  await expect(page.getByText('Выплачено', { exact: true })).toBeVisible()
})

test('trainer statement uses URL dates and explains closed and empty periods', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T09:00:00Z'))
  await page.addInitScript(() => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.role', 'ADMIN')
    localStorage.setItem('horsecrm.email', 'admin@test.local')
  })
  await page.route('**/api/finance/closed-periods', route => route.fulfill({ json: [{ from: '2026-11-01', to: '2026-12-01' }] }))
  await page.route('**/api/payroll/statements?*', route => {
    const month = new URL(route.request().url()).searchParams.get('month')
    return route.fulfill({ json: month === '2026-11' ? [{
      id, type: 'FINAL_SALARY', status: 'APPROVED', trainer: { name: 'Анна Иванова' },
      periodStart: '2026-11-01', periodEnd: '2026-11-30', lessonBreakdown: [], lessonsCount: 1,
      nominalBase: '1000', accrued: '300', advanceDeducted: '0', totalAmount: '300',
    }] : [] })
  })
  const closedMessage = 'Финансовый период закрыт. Ведомости за выбранные даты уже сохранены и доступны в списке.'
  await page.route('**/api/payroll/statements/generate', route => {
    const body = route.request().postDataJSON() as { month: string; type: string; periodStart: string; periodEnd: string }
    if (body.month === '2026-11') {
      expect(body).toEqual({ month: '2026-11', type: 'FINAL_SALARY', periodStart: '2026-11-01', periodEnd: '2026-11-30' })
      return route.fulfill({ status: 409, json: { code: 'TRAINER_STATEMENT_PERIOD_CLOSED', message: closedMessage } })
    }
    expect(body).toEqual({ month: '2026-12', type: 'ADVANCE', periodStart: '2026-12-01', periodEnd: '2026-12-15' })
    return route.fulfill({ json: [] })
  })
  await page.goto('/staff?tab=trainers&from=2026-11-01&to=2026-11-30')
  await expect(page.getByRole('textbox', { name: 'Месяц ведомости' })).toHaveValue('2026-11')
  await expect(page.getByText('Анна Иванова', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Выплатить из основной кассы' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Зачесть уже проведённую выплату из кассы' })).toHaveCount(0)
  const generate = page.getByRole('button', { name: 'Сформировать ведомость', exact: true })
  await generate.click()
  await expect(page.locator('.ant-message')).toContainText(closedMessage)
  await expect(page.getByText('Анна Иванова', { exact: true })).toBeVisible()

  const type = page.getByRole('combobox', { name: 'Тип ведомости' })
  await type.press('ArrowDown')
  await page.getByRole('option', { name: 'Аванс', exact: true }).click()
  await expect(page).toHaveURL(/from=2026-11-01&to=2026-11-15&payoutType=ADVANCE/)
  await page.goBack()
  await expect(page.getByText('Анна Иванова', { exact: true })).toBeVisible()
  await page.goto('/staff?tab=trainers&from=2026-12-01&to=2026-12-15')
  await expect(page.getByRole('textbox', { name: 'Месяц ведомости' })).toHaveValue('2026-12')
  await generate.click()
  await expect(page.locator('.ant-message')).toContainText('нет проведённых занятий у активных тренеров')
})

for (const width of [1440, 390]) test(`advance, final salary and cash day closing at ${width}px`, async ({ page }, info) => {
  test.setTimeout(60000)
  await page.clock.setFixedTime(new Date('2026-11-20T09:00:00Z'))
  await page.setViewportSize({ width, height: 844 })
  await page.addInitScript(() => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.role', 'OWNER')
    localStorage.setItem('horsecrm.email', 'admin@test.local')
  })
  type Statement = { id: string; type: string; status: string; totalAmount: string; advanceDeducted: string }
  let rows: Statement[] = [], failPay = true, payments = 0
  const present = (row: Statement) => ({ ...row, trainerId: id, trainer: { id, name: 'Анна Иванова', fullName: 'Анна Иванова' }, staff: null, lessonsCount: 2, nominalBase: '2000', accrued: '600',
    periodStart: '2026-11-01', periodEnd: '2026-11-15', lessonBreakdown: [{ id, startTime: '2026-11-02T07:00Z', serviceName: 'Индивидуальное занятие', nominalPrice: '2000', trainerPayout: '600' }] })
  await page.route('**/api/payroll/statements?*', route => route.fulfill({ json: rows.map(present) }))
  await page.route('**/api/payroll/statements/generate', route => {
    const body = route.request().postDataJSON() as { type: string; month: string; periodStart: string; periodEnd: string }
    expect(body.periodStart.slice(0, 7)).toBe(body.month)
    const final = body.type === 'FINAL_SALARY'
    if (final) expect(body.periodEnd.endsWith('-30')).toBe(true)
    rows.push({ id: final ? '22222222-2222-4222-8222-222222222222' : id, type: body.type, status: 'DRAFT', totalAmount: final ? '300' : '600', advanceDeducted: final ? '300' : '0' })
    return route.fulfill({ json: rows.map(present) })
  })
  await page.route('**/api/payroll/statements/*/approve', route => {
    rows.at(-1)!.status = 'APPROVED'; return route.fulfill({ json: present(rows.at(-1)!) })
  })
  await page.route('**/api/payroll/statements/*/pay', async route => {
    payments++
    if (failPay) { failPay = false; return route.fulfill({ status: 409, json: { message: 'Касса изменилась. Повторите выплату' } }) }
    rows.at(-1)!.status = 'PAID'; return route.fulfill({ json: present(rows.at(-1)!) })
  })
  await page.goto('/staff?tab=payroll&from=2026-11-01&to=2026-11-15&payoutType=ADVANCE')
  await expect(page.getByText('Ведомостей пока нет. Выберите период и сформируйте расчёт.')).toBeVisible()
  await page.getByRole('button', { name: 'Сформировать ведомость', exact: true }).click()
  await page.getByText('Показать расчёт', { exact: true }).click()
  await expect(page.getByText('Индивидуальное занятие', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Утвердить', exact: true }).click()
  await page.getByRole('dialog', { name: 'Утвердить ведомость?' }).getByRole('button', { name: 'Утвердить', exact: true }).click()
  await page.getByRole('button', { name: 'Выплатить из основной кассы', exact: true }).click()
  const pay = page.getByRole('dialog', { name: 'Выплатить из основной кассы?' })
  await pay.getByRole('button', { name: 'Выплатить', exact: true }).click()
  await expect(pay.getByRole('alert')).toContainText('Касса изменилась')
  await pay.getByRole('button', { name: 'Выплатить', exact: true }).click()
  await expect(page.getByText('Выплачено', { exact: true })).toBeVisible()
  expect(payments).toBe(2)
  await page.getByRole('combobox', { name: 'Тип ведомости' }).focus()
  await page.getByRole('combobox', { name: 'Тип ведомости' }).press('ArrowDown')
  await page.getByRole('option', { name: 'Зарплата', exact: true }).click()
  await expect(page).toHaveURL(/from=2026-11-01&to=2026-11-30&payoutType=FINAL_SALARY/)
  await page.getByRole('button', { name: 'Сформировать ведомость', exact: true }).click()
  await expect(page.getByText('300,00 руб.', { exact: true }).first()).toBeVisible()
  await page.screenshot({ path: info.outputPath(`statements-${width}.png`), fullPage: true })
  await page.route('**/api/payments/shifts/current', route => route.fulfill({ json: null }))
  await page.route('**/api/finance/summary?*', route => route.fulfill({ json: { operations: [], operationsCount: 0 } }))
  await page.route('**/api/finance/expenses?*', route => route.fulfill({ json: { data: [], total: 0 } }))
  const snapshot = { isClosed: false, pendingLessons: 0, warnings: [], cashboxes: ['MAIN', 'BOARDING'].map(cashbox => ({ cashbox, opening: '1000', income: '500', expense: '300', closing: '1200', oneOff: '200', memberships: '200', other: '100' })), memberships: { recognizedRevenue: '200', remainingLessons: 4, deferred: '800' } }
  await page.route('**/api/finance/closing-preview?*', route => route.fulfill({ json: snapshot }))
  await page.route('**/api/finance/close-period', route => route.fulfill({ json: { ...snapshot, isClosed: true } }))
  await page.goto('/payments')
  const trigger = page.getByRole('button', { name: 'Закрытие кассового дня', exact: true })
  await trigger.click()
  const closing = page.getByRole('dialog', { name: 'Закрытие кассового дня', exact: true })
  await expect(closing.getByText('Касса клуба', { exact: true })).toBeVisible()
  await expect(closing.getByText('Касса постоя', { exact: true })).toBeVisible()
  await expect(closing.getByText('4 шт.', { exact: true })).toBeVisible()
  await expect(closing.getByRole('button', { name: 'Подтвердить закрытие периода' })).toBeEnabled()
  await page.screenshot({ path: info.outputPath(`closing-${width}.png`), fullPage: true })
  await closing.getByRole('button', { name: 'Подтвердить закрытие периода' }).click()
  await page.getByRole('dialog', { name: 'Закрыть выбранный день?' }).getByRole('button', { name: 'Закрыть период', exact: true }).click()
  await expect(closing.getByText('Период закрыт. Редактирование заблокировано.')).toBeVisible()
  await expect(closing.getByRole('button', { name: 'Подтвердить закрытие периода' })).toBeDisabled()
  await closing.getByRole('button', { name: 'Отмена', exact: true }).click()
  await expect(trigger).toBeFocused()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('owner reconciles multiple November statements against an existing December expense', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-01T12:00:00+03:00'))
  await page.addInitScript(() => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.role', 'OWNER')
    localStorage.setItem('horsecrm.email', 'owner@test.local')
  })
  const statementIds = [id, '22222222-2222-4222-8222-222222222222']
  const expenseId = '33333333-3333-4333-8333-333333333333'
  const action = 'Зачесть уже проведённую выплату из кассы'
  let paid = false, reconciliations = 0, cashWrites = 0
  await page.route('**/api/payroll/calculate?*', route => route.fulfill({ json: { data: [], total: 0 } }))
  await page.route('**/api/payroll/calculations?*', route => route.fulfill({ json: { data: [], total: 0 } }))
  await page.route('**/api/payroll/statements?*', route => route.fulfill({ json: statementIds.map((statementId, index) => {
    const amount = index === 0 ? '100000' : '25300'
    return { id: statementId, type: 'FINAL_SALARY', status: paid ? 'PAID' : 'DRAFT', trainer: { name: index === 0 ? 'Анна Иванова' : 'Елена Петрова' },
      periodStart: '2026-11-01', periodEnd: '2026-11-30', lessonBreakdown: [], lessonsCount: 0,
      nominalBase: amount, accrued: amount, advanceDeducted: '0', totalAmount: amount }
  }) }))
  await page.route('**/api/payroll/statements/reconciliation-expenses?*', route => {
    expect(new URL(route.request().url()).searchParams.get('month')).toBe('2026-12')
    return route.fulfill({ json: [{ id: expenseId, date: '2026-12-01T08:00:00Z', description: 'Выплата за ноябрь', amount: '125300', paymentMethod: 'CASH' }] })
  })
  await page.route('**/api/payroll/statements/reconcile', route => {
    expect(route.request().postDataJSON()).toEqual({ statementIds, expenseId })
    paid = true
    reconciliations++
    return route.fulfill({ json: [] })
  })
  await page.route('**/api/finance/expenses', route => { cashWrites++; return route.fulfill({ status: 500 }) })
  await page.goto('/staff?tab=payroll&from=2026-11-01&to=2026-11-30&payoutType=FINAL_SALARY')
  await page.getByRole('button', { name: action }).click()
  const drawer = page.getByRole('dialog', { name: action })
  const statements = drawer.getByRole('combobox', { name: 'Ведомости для зачёта' })
  await statements.click()
  await page.locator('.ant-select-dropdown:visible').getByText(/Анна Иванова/).click()
  await page.locator('.ant-select-dropdown:visible').getByText(/Елена Петрова/).click()
  await drawer.getByRole('combobox', { name: 'Кассовый расход' }).click()
  await page.locator('.ant-select-dropdown:visible').getByText(/Выплата за ноябрь/).click()
  await drawer.getByRole('button', { name: 'Зачесть выплату' }).click()
  await expect(page.getByText('Выплачено', { exact: true })).toHaveCount(2)
  expect(reconciliations).toBe(1)
  expect(cashWrites).toBe(0)
})
