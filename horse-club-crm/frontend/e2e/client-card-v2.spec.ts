import { test, expect } from './fixtures'

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.email', 'qa@example.com')
    localStorage.setItem('horsecrm.role', 'ADMIN')
  })
})

const id = '00000000-0000-4000-8000-000000000091'
const client = { id, name: 'Анна Орлова', firstName: 'Анна', lastName: 'Орлова', phone: '+79000000000',
  email: 'demo@example.invalid', isRider: true, isPayer: false, clientType: 'REGULAR', birthDate: '2002-05-14',
  preferredTrainer: { id: 'trainer', name: 'Ольга Соколова' }, preferredHorse: { id: 'horse', name: 'Каштан' }, riderLevel: 'Любитель',
  medicalNotes: '', preferences: 'Любит индивидуальные занятия', createdAt: '2026-10-01T10:00:00Z' }
const membership = { id: '00000000-0000-4000-8000-000000000093', title: '8 индивидуальных занятий',
  type: 'fixed_lessons', isActive: true, totalLessons: 8, remainedLessons: 5, validUntil: '2099-01-20T12:00:00Z', payments: [], members: [] }
const bookings = [26, 22, 18, 12].map((day, i) => ({ id: 'booking' + i, attendanceStatus: 'ATTENDED', horse: { name: 'Каштан' },
  membership: { id: membership.id }, lesson: { id: 'lesson' + i, startTime: '2026-12-' + day + 'T09:00:00Z',
  status: 'COMPLETED', service: { title: 'Индивидуальная' }, trainer: { name: 'Ольга Соколова' } } }))
const payments = [20, 12, 8].map((day, i) => ({ id: 'payment' + i, amount: i ? 2000 : 14400, description: i ? 'Разовое занятие' : 'Абонемент',
  status: 'PAID', paidAt: '2026-12-' + String(day).padStart(2, '0') + 'T09:00:00Z' }))
const boarding = [{ id: 'contract', status: 'ACTIVE', horse: { name: 'Валдай' }, stall: { name: 'Денник 7' }, monthlyRate: 25000, startsAt: '2026-12-01', payments: [] }]

for (const width of [1440, 390, 320]) {
  test(`client card overview and full tabs at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 })
    await page.route('**/api/clients?*', r => r.fulfill({ json: [client], headers: { 'x-total-count': '1' } }))
    await page.route(`**/api/clients/${id}`, r => r.fulfill({ json: { ...client, memberships: [membership], bookings, payments, boardingContracts: boarding } }))
    await page.goto('/clients')
    await page.getByRole('button', { name: client.name, exact: true }).click()
    const card = page.getByRole('dialog', { name: 'Карточка клиента', exact: true })
    await expect(card.getByRole('heading', { name: client.name })).toBeVisible()
    await expect(card.getByRole('region', { name: 'Активный абонемент' })).toContainText('5 / 8 занятий')
    await expect(card.getByRole('region', { name: 'Последние занятия' })).toContainText('Индивидуальная')
    await expect(card.getByRole('region', { name: 'Последние занятия' }).locator('.ant-list-item')).toHaveCount(3)
    await expect(card.getByRole('region', { name: 'Контакты и соцсети' })).toContainText('demo@example.invalid')
    expect(await card.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1)
    if (width !== 320) await page.screenshot({ path: testInfo.outputPath('client-overview.png'), animations: 'disabled' })
    await card.getByRole('tab', { name: 'Обзор', exact: true }).focus()
    await page.keyboard.press('ArrowRight')
    await expect(card.getByRole('tab', { name: /Абонементы/ })).toHaveAttribute('aria-selected', 'true')
    await page.keyboard.press('Home')
    await expect(card.getByRole('tab', { name: 'Обзор', exact: true })).toBeFocused()
    await card.getByText('Заметки и особенности', { exact: true }).click()
    await expect(card.getByText('Любит индивидуальные занятия', { exact: true })).toBeVisible()
    await card.getByRole('button', { name: /Все занятия/ }).click()
    await expect(card.getByRole('tabpanel').locator('.ant-list-item')).toHaveCount(4)
    await card.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await card.getByRole('button', { name: /Все оплаты/ }).click()
    await expect(card.getByRole('tabpanel').locator('.ant-list-item')).toHaveCount(3)
    await card.getByRole('tab', { name: 'Обзор', exact: true }).click()
    await card.getByRole('button', { name: /Постой: договоров/ }).click()
    await expect(card.getByRole('tabpanel')).toContainText('Валдай')
    await expect(card.getByRole('tabpanel')).toContainText('Денник 7')
    await card.getByRole('button', { name: 'Закрыть', exact: true }).click()
    await expect(card).toBeHidden()
  })
}

test('client card sparse and deposit summary', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  const sparse = { ...client, name: 'Мария Новикова', firstName: 'Мария', lastName: 'Новикова', clientType: 'ONE_TIME', phone: null,
    email: null, birthDate: null, preferredTrainer: null, preferredHorse: null, riderLevel: null, preferences: '' }
  let deposit = false
  await page.route('**/api/clients?*', r => r.fulfill({ json: [sparse], headers: { 'x-total-count': '1' } }))
  await page.route(`**/api/clients/${id}`, r => r.fulfill({ json: { ...sparse, memberships: deposit ? [{ ...membership, type: 'deposit', title: 'Депозит', remainingUnits: '1250.50', initialUnits: '4000' }] : [], bookings: [], payments: [], boardingContracts: [] } }))
  await page.goto('/clients')
  const card = page.getByRole('dialog', { name: 'Карточка клиента', exact: true })
  await page.getByRole('button', { name: sparse.name, exact: true }).click()
  await expect(card.getByText('Нет активного абонемента')).toBeVisible()
  await expect(card.getByRole('button', { name: 'Сделать постоянным' })).toBeVisible()
  await expect(card.getByRole('link', { name: '+ Выдать абонемент' })).toHaveAttribute('href', '/memberships/new?clientId=' + id)
  await page.screenshot({ path: testInfo.outputPath('client-sparse.png'), animations: 'disabled' })
  deposit = true
  await page.reload()
  const band = card.getByRole('region', { name: 'Активный абонемент' })
  await expect(band).toContainText(/1\s?250,50\s?₽/)
  await expect(band).not.toContainText('занятий')
})
