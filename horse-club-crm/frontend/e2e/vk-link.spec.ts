import { test, expect } from './fixtures'

const id = '11111111-1111-4111-8111-111111111111'
const profile = { id, name: 'Анна Орлова', firstName: 'Анна', lastName: 'Орлова', phone: null, vkId: null as string | null,
  membership: null, isRider: true, isPayer: false, createdAt: '2026-10-08T10:00:00Z', preferences: '' }

for (const width of [1280, 390]) test(`trainer VK binding uses unified staff form with conflict recovery at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 })
  let vkId: string | null = null, fail = true
  const person = () => ({ id, userId: id, fullName: 'Анна Орлова', roleTitle: 'Тренер', phone: null, isActive: true,
    shiftRate: null, lessonRate: null, groupLessonRate: null, lessonPercentage: null,
    user: { role: 'TRAINER', trainerId: id, crmAccess: false, vkId, trainer: { id, name: 'Анна Орлова', isActive: true } } })
  await page.route('**/api/staff?*', route => route.fulfill({ json: { data: [person()], total: 1 } }))
  await page.route('**/api/staff/candidates', route => route.fulfill({ json: [] }))
  await page.route(`**/api/staff/${id}`, route => {
    if (fail) return route.fulfill({ status: 409, json: { message: 'Этот VK ID уже привязан к другому профилю' } })
    const body = route.request().postDataJSON() as { vkId: string | null }
    vkId = body.vkId ? '42' : null
    return route.fulfill({ json: person() })
  })
  await page.route('**/api/lessons?*', route => route.fulfill({ json: [] }))
  await page.goto('/trainers')
  await expect(page).toHaveURL(/\/staff\?role=TRAINER$/)
  await page.getByText('Таблица', { exact: true }).click()
  const edit = page.getByRole('button', { name: 'Редактировать', exact: true })
  const openEdit = async () => {
    if (width >= 1024) await page.getByRole('button', { name: /Действия$/ }).click()
    await edit.click()
  }
  await openEdit()
  const drawer = page.getByRole('dialog', { name: 'Редактирование сотрудника: Анна Орлова' })
  const input = drawer.getByLabel('VK ID или ссылка на страницу')
  await input.fill('vk.com/id42')
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer.getByRole('alert')).toContainText('VK ID уже привязан')
  await expect(input).toHaveValue('vk.com/id42')
  await expect(page.locator('.ant-message-error')).toHaveText('Этот VK ID уже привязан к другому профилю')
  fail = false
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer).not.toBeVisible()
  await openEdit()
  await expect(drawer.getByRole('link', { name: /Страница ВКонтакте/ })).toHaveAttribute('href', 'https://vk.com/id42')
  await input.fill('')
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer).not.toBeVisible()
  await openEdit()
  await expect(drawer.getByText('VK не привязан', { exact: true })).toBeVisible()
})

test('legacy trainer edit route opens unified staff management', async ({ page }) => {
  await page.route('**/api/staff?*', route => route.fulfill({ json: { data: [], total: 0 } }))
  await page.goto(`/trainers/edit/${id}`)
  await expect(page).toHaveURL(/\/staff\?role=TRAINER$/)
  await expect(page.getByRole('button', { name: '+ Добавить сотрудника', exact: true })).toBeVisible()
})
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.email', 'qa@example.com')
    localStorage.setItem('horsecrm.role', 'ADMIN')
    localStorage.setItem('horse_crm_clients_columns_v1', JSON.stringify([{ key: 'vk', visible: true }]))
  })
})

for (const width of [1280, 320]) test(`direct VK link, error recovery and clearing at ${width}px`, async ({ page }) => {
  await page.setViewportSize({ width, height: 850 })
  let vkId: string | null = null
  let fail = true
  await page.route('**/api/clients?*', route => route.fulfill({ json: [{ ...profile, vkId }], headers: { 'x-total-count': '1' } }))
  await page.route(`**/api/clients/${id}`, async route => {
    if (route.request().method() !== 'PATCH') return route.fulfill({ json: { ...profile, vkId } })
    const input = route.request().postDataJSON()
    expect(Object.keys(input)).toEqual(['vkId'])
    if (fail) return route.fulfill({ status: 409, json: { message: 'Этот VK ID уже привязан к другому клиенту или сотруднику' } })
    vkId = input.vkId ? '42' : null
    await route.fulfill({ json: { ...profile, vkId } })
  })
  await page.goto('/clients')
  const trigger = page.getByRole('button', { name: 'Привязать VK', exact: true })
  await trigger.click()
  const drawer = page.getByRole('dialog')
  const input = drawer.getByLabel('VK ID или ссылка на страницу')
  await input.fill('https://vk.com/username')
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer.getByRole('alert')).toContainText('уже привязан')
  await expect(input).toHaveValue('https://vk.com/username')
  fail = false
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer).not.toBeVisible()
  await expect(page.getByRole('link', { name: 'Страница ВКонтакте' })).toHaveAttribute('href', 'https://vk.com/id42')
  await page.getByRole('button', { name: 'Изменить VK', exact: true }).click()
  await expect(input).toHaveValue('42')
  await input.fill('')
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(trigger).toBeVisible()
  expect(vkId).toBeNull()
  await expect(page.getByText('VK не привязан', { exact: true })).toBeVisible()
})

test('all employee roles support direct binding from user cards', async ({ page }) => {
  let vkId: string | null = null
  await page.route('**/api/users?*', route => route.fulfill({ json: [{ id, email: 'trainer@example.com', role: 'TRAINER', createdAt: profile.createdAt, vkId }], headers: { 'x-total-count': '1' } }))
  await page.route(`**/api/users/${id}`, async route => {
    expect(route.request().postDataJSON()).toEqual({ vkId: '@trainer' })
    vkId = '77'
    await route.fulfill({ json: { id, vkId } })
  })
  await page.goto('/users')
  await page.getByRole('button', { name: /Действия$/ }).click()
  await page.getByRole('button', { name: 'Привязать VK', exact: true }).click()
  const drawer = page.getByRole('dialog')
  await drawer.getByLabel('VK ID или ссылка на страницу').fill('@trainer')
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Страница ВКонтакте' })).toHaveAttribute('href', 'https://vk.com/id77')
})

test('staff drawer saves VK with the employee profile and displays its existing link', async ({ page }) => {
  const person = { id, userId: id, fullName: 'Иван Тренер', roleTitle: 'Тренер', isActive: true, phone: null,
    shiftRate: null, lessonRate: null, groupLessonRate: null, lessonPercentage: null, user: { vkId: '77' } }
  let saved = false
  await page.route('**/api/staff?*', route => route.fulfill({ json: { data: [person], total: 1 } }))
  await page.route(`**/api/staff/${id}`, async route => {
    const body = route.request().postDataJSON()
    expect(body.vkId).toBe('vk.com/coach')
    expect(body.fullName).toBe(person.fullName)
    person.user.vkId = '88'; saved = true
    await route.fulfill({ json: person })
  })
  await page.goto('/staff?tab=employees')
  await page.getByRole('button', { name: /Действия$/ }).click()
  await page.getByRole('button', { name: /Редактировать/ }).click()
  const drawer = page.getByRole('dialog')
  await expect(drawer.getByRole('link', { name: 'Страница ВКонтакте' })).toHaveAttribute('href', 'https://vk.com/id77')
  await drawer.getByLabel('VK ID или ссылка на страницу').fill('vk.com/coach')
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer).not.toBeVisible()
  expect(saved).toBe(true)
})

test('read-only catalog hides VK mutations', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('horsecrm.role', 'STABLE_WORKER'))
  await page.route('**/api/clients?*', route => route.fulfill({ json: [profile], headers: { 'x-total-count': '1' } }))
  await page.goto('/clients')
  await expect(page.getByRole('button', { name: 'Анна Орлова', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Привязать VK', exact: true })).toHaveCount(0)
})

test('drawer supports dark theme, reduced motion and Escape', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.route('**/api/clients?*', route => route.fulfill({ json: [profile], headers: { 'x-total-count': '1' } }))
  await page.goto('/clients')
  await page.getByRole('button', { name: 'Включить тёмную тему' }).click()
  await expect(page.getByRole('button', { name: 'Включить светлую тему' })).toBeVisible()
  const trigger = page.getByRole('button', { name: 'Привязать VK', exact: true })
  await trigger.focus()
  await expect(trigger).toBeFocused()
  await trigger.press('Enter')
  await expect(page.getByRole('dialog').getByLabel('VK ID или ссылка на страницу')).toBeVisible()
  await page.screenshot({ path: 'test-results/vk-direct-dark.png', fullPage: true })
  await page.getByRole('dialog').getByLabel('VK ID или ссылка на страницу').focus()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).not.toBeVisible()
  await expect(trigger).toBeFocused()
})
