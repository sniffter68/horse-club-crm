import { test, expect, type Page } from './fixtures'

const id = '11111111-1111-4111-8111-111111111111'
async function setup(page: Page, readOnly = false) {
  await page.addInitScript(readOnly => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.role', readOnly ? 'MANAGER' : 'ADMIN')
    localStorage.setItem('horsecrm.email', 'qa@example.com')
  }, readOnly)
  if (readOnly) await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: { role: 'MANAGER', modules: ['SCHEDULE', 'STABLES', 'VETERINARY', 'CASHBOX', 'STAFF_PAYROLL'].map(module => ({ module, isEnabled: true, accessLevel: 'READ_ONLY' })) } }))
  await page.route('**/api/staff/candidates', route => route.fulfill({ json: [] }))
  let onDuty = false, fail = true
  let rows: Record<string, unknown>[] = []
  await page.route('**/api/settings/club-schedule', route => route.fulfill({ json: { openTime: '09:00', closeTime: '21:00', daysOfWeekOff: [] } }))
  for (const resource of ['clients', 'horses', 'arenas', 'services', 'lessons', 'bookings']) await page.route(`**/api/${resource}?*`, route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  await page.route('**/api/bookings/horse-issues?*', route => route.fulfill({ json: [] }))
  await page.route('**/api/horses/workload?*', route => route.fulfill({ json: [] }))
  await page.route('**/api/trainers?*', route => route.fulfill({ json: rows.filter(row => row.isActive).map(row => ({ id, name: row.fullName, fullName: row.fullName, isActive: true })), headers: { 'x-total-count': String(rows.length) } }))
  await page.route('**/api/staff?*', route => route.fulfill({ json: { data: rows.map(row => ({ ...row, shifts: onDuty ? [{ id }] : [] })), total: rows.length } }))
  await page.route('**/api/staff', route => {
    const body = route.request().postDataJSON()
    expect(body).toMatchObject({ fullName: 'Анна Иванова', role: 'TRAINER', createCrmAccess: false })
    expect(body.userId).toBeUndefined()
    if (fail) { fail = false; return route.fulfill({ status: 409, json: { message: 'Этот телефон уже используется' } }) }
    rows = [{ ...body, id, userId: id, isActive: true, user: { role: 'TRAINER', vkId: '12345', trainerId: id, crmAccess: false } }]
    return route.fulfill({ status: 201, json: rows[0] })
  })
  await page.route('**/api/shifts/start', route => { onDuty = true; return route.fulfill({ json: { id } }) })
  await page.route('**/api/shifts/end', route => { onDuty = false; return route.fulfill({ json: { id } }) })
  await page.route(`**/api/staff/${id}/archive`, route => { rows = rows.map(row => ({ ...row, isActive: false })); return route.fulfill({ json: rows[0] }) })
  return { seed: () => { rows = [{ id, userId: id, fullName: 'Анна Иванова', roleTitle: 'Тренер', isActive: true, user: { role: 'TRAINER', vkId: '12345' } }] } }
}

for (const width of [1440, 390]) test(`staff lifecycle drawer, errors, shifts and archive at ${width}px`, async ({ page }, info) => {
  await setup(page)
  await page.setViewportSize({ width, height: 900 })
  await page.goto('/staff')
  await expect(page.getByText('Сотрудников пока нет.', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: '+ Добавить сотрудника', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Добавить сотрудника', exact: true })
  await drawer.getByRole('textbox', { name: 'ФИО', exact: true }).fill('Анна Иванова')
  await drawer.getByRole('textbox', { name: 'Должность', exact: true }).fill('Тренер')
  await drawer.getByRole('combobox', { name: 'Роль', exact: true }).focus()
  await page.keyboard.press('ArrowDown')
  await page.locator('.ant-select-dropdown:visible').getByText('Тренер', { exact: true }).click()
  await page.screenshot({ path: info.outputPath(`staff-drawer-${width}.png`), fullPage: true })
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer.getByText('Этот телефон уже используется')).toBeVisible()
  await expect(drawer.getByRole('textbox', { name: 'ФИО', exact: true })).toHaveValue('Анна Иванова')
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer).toBeHidden()
  await expect(page.getByText('Анна Иванова', { exact: true }).first()).toBeVisible()
  await page.goto('/schedule')
  if (width === 390) await page.getByRole('button', { name: 'Фильтры', exact: true }).click()
  await page.getByRole('combobox', { name: 'Фильтр по тренеру', exact: true }).press('ArrowDown')
  await expect(page.locator('.ant-select-dropdown:visible').getByText(/Анна Иванова/)).toBeVisible()
  await page.keyboard.press('Escape')
  if (width === 390) await page.getByRole('button', { name: 'Фильтры', exact: true }).click()
  await page.getByRole('button', { name: 'Записать на тренировку', exact: true }).click()
  await page.getByRole('dialog').getByRole('combobox', { name: 'Тренер', exact: true }).click()
  await expect(page.locator('.ant-select-dropdown:visible').getByText(/Анна Иванова/)).toBeVisible()
  await page.goto('/staff')
  if (width >= 1024) await page.getByRole('button', { name: /Действия$/ }).click()
  await page.getByRole('button', { name: 'Начать смену', exact: true }).click()
  await expect(page.getByText('На смене', { exact: true })).toBeVisible()
  if (width >= 1024) await page.getByRole('button', { name: /Действия$/ }).click()
  await page.getByRole('button', { name: 'Закончить смену', exact: true }).click()
  await expect(page.getByText('Выходной', { exact: true })).toBeVisible()
  if (width >= 1024) await page.getByRole('button', { name: /Действия$/ }).click()
  await page.getByRole('button', { name: 'Архивировать', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Архивировать', exact: true }).click()
  await expect(page.getByText('В архиве', { exact: true })).toBeVisible()
  await expect(page.getByRole('dialog')).toBeHidden()
  await page.screenshot({ path: info.outputPath(`staff-list-${width}.png`), fullPage: true })
})

test('staff read-only hides mutations and preserves filters', async ({ page }) => {
  const state = await setup(page, true); state.seed()
  await page.goto('/staff?role=TRAINER&activity=active')
  await expect(page.getByText('Анна Иванова', { exact: true }).first()).toBeVisible()
  for (const name of ['+ Добавить сотрудника', 'Редактировать', 'Начать смену', 'Архивировать']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0)
  await expect(page).toHaveURL(/role=TRAINER/)
})

for (const role of ['ADMIN', 'OWNER'] as const) test(`${role} login opens CRM navigation and staff management`, async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const account = { id, email: 'account@example.test', role, crmAccess: true }
  const profileId = '22222222-2222-4222-8222-222222222222'
  let attached = false
  await page.route('**/api/auth/login', route => route.fulfill({ json: { access_token: 'cookie-session', user: account } }))
  await page.route('**/api/auth/me', route => route.fulfill({ json: account }))
  await page.route('**/api/users?*', route => route.fulfill({ json: [{ ...account, createdAt: '2026-11-01T10:00:00Z' }],
    headers: { 'x-total-count': '1' } }))
  await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: {
    role, modules: ['SCHEDULE', 'STABLES', 'VETERINARY', 'CASHBOX', 'STAFF_PAYROLL']
      .map(module => ({ module, isEnabled: true, accessLevel: 'FULL' })),
  } }))
  await page.route('**/api/staff/candidates', route => route.fulfill({ json: attached ? [] : [account] }))
  await page.route('**/api/staff?*', route => route.fulfill({ json: attached ? { total: 1, data: [
    { id: profileId, userId: id, fullName: 'Валерий Соколов', roleTitle: 'Руководитель клуба', isActive: true, user: account },
  ] } : { total: 0, data: [] } }))
  await page.route('**/api/staff', route => {
    const body: unknown = route.request().postDataJSON()
    expect(body).toMatchObject({ userId: id, role: 'OWNER', fullName: 'Валерий Соколов' })
    expect(body).not.toHaveProperty('createCrmAccess')
    attached = true
    return route.fulfill({ status: 201, json: { id: profileId } })
  })

  await page.goto('/staff')
  await expect(page).toHaveURL(/\/login/)
  await page.getByLabel('Email').fill(account.email)
  await page.getByLabel('Пароль').fill('test-password')
  await page.getByRole('button', { name: 'Войти', exact: true }).click()
  await expect(page).toHaveURL(/\/staff$/)
  await expect(page.getByRole('heading', { name: 'Персонал' })).toBeVisible()
  const navigation = page.getByRole('complementary')
  await expect(navigation.getByRole('link', { name: 'Дашборд', exact: true })).toBeVisible()
  for (const [category, links] of [
    ['Занятия', ['Расписание', 'Журнал занятий']],
    ['Клиенты и финансы', ['Клиенты', 'Абонементы', 'Тарифы', 'Оплаты', 'Касса', 'Финансовые отчёты']],
    ['Лошади и постой', ['Лошади', 'Карта денников', 'Денники', 'Договоры постоя']],
    ['Ветеринария', ['Ветжурнал', 'Процедуры', 'Препараты', 'Специалисты', 'Печать бланков А4' ]],
    ['Клуб и команда', ['Персонал', 'Услуги', 'Манежи']],
    ['Администрирование', ['Пользователи', 'Настройки']],
  ] as const) {
    const menu = navigation.getByRole('menuitem', { name: new RegExp(category + '$') })
    if (await menu.getAttribute('aria-expanded') === 'false') await menu.click()
    for (const link of links) await expect(navigation.getByRole('link', { name: link, exact: true })).toBeVisible()
  }
  await expect(navigation.getByRole('link', { name: 'Журнал здоровья', exact: true })).toHaveCount(0)
  for (const tab of ['Сотрудники', 'График', 'Зарплата'])
    await expect(page.getByRole('tab', { name: tab, exact: true })).toBeVisible()
  for (const endpoint of ['calculate', 'calculations']) await page.route('**/api/payroll/' + endpoint + '?*', route => route.fulfill({ json: { data: [], total: 0 } }))
  await page.route('**/api/payroll/statements?*', route => route.fulfill({ json: [] }))
  await page.getByRole('tab', { name: 'Зарплата', exact: true }).click()
  await expect(page.getByText('История ведомостей', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Сформировать ведомость' })).toBeVisible()
  await page.getByRole('tab', { name: 'Сотрудники' }).click()
  const add = page.getByRole('button', { name: '+ Добавить сотрудника', exact: true })
  await expect(add).toBeEnabled()
  await navigation.getByRole('link', { name: 'Пользователи', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Создать', exact: true })).toBeVisible()
  const accountRow = page.getByRole('row', { name: /account@example.test/ })
  await expect(accountRow.getByText(role, { exact: true })).toBeVisible()
  await expect(accountRow.getByText('Включён', { exact: true })).toBeVisible()
  if (role === 'ADMIN') return
  await page.goto('/staff')

  await add.click()
  const drawer = page.getByRole('dialog', { name: 'Добавить сотрудника', exact: true })
  await drawer.getByRole('combobox', { name: 'Учетная запись' }).click()
  await page.locator('.ant-select-dropdown:visible').getByText(account.email, { exact: true }).click()
  await expect(drawer.getByRole('combobox', { name: 'Роль', exact: true })).toBeDisabled()
  await expect(drawer.getByText('Владелец клуба', { exact: true })).toBeVisible()
  await drawer.getByRole('textbox', { name: 'ФИО', exact: true }).fill('Валерий Соколов')
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer).toBeHidden()
  const row = page.getByRole('row', { name: /Валерий Соколов/ })
  await expect(row.getByText('Владелец клуба', { exact: true })).toBeVisible()
  const access = row.getByRole('switch', { name: 'Доступ в CRM: Валерий Соколов' })
  await expect(access).toBeChecked()
  await expect(access).toBeDisabled()
  await page.getByRole('button', { name: 'Владелец и администраторы', exact: true }).click()
  await expect(page).toHaveURL(url => url.searchParams.get('group') === 'administration')
  await expect(row.getByText('Владелец клуба', { exact: true })).toBeVisible()

  await page.evaluate(() => localStorage.setItem('horsecrm.role', 'ADMIN'))
  await page.reload()
  await expect.poll(() => page.evaluate(() => localStorage.getItem('horsecrm.role'))).toBe('OWNER')
  await expect(row.getByText('Владелец клуба', { exact: true })).toBeVisible()
})
