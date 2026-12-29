import type { Route } from '@playwright/test'
import { test, expect, type Page } from './fixtures'
import { DateTime } from 'luxon'
const horseId = '3b241101-e2bb-4255-8caf-4136c566a962'
const horse = { id: horseId, name: 'Валдай', healthStatus: 'HEALTHY', status: 'active', healthLogs: [], boardingContracts: [], bookings: [] }
const seed = { id: '4b241101-e2bb-4255-8caf-4136c566a962', horseId, horse, type: 'FARRIER', title: 'Плановая расчистка', specialist: 'Иван Коваль', performedAt: '2026-10-01T09:00Z', nextDueDate: '2026-11-15T09:00Z', dueStatus: 'soon', notes: 'Ограничить нагрузку' }
const initialTemplates = [
  { id: '90000000-0000-4000-8000-000000000001', title: 'Грипп + столбняк', type: 'VACCINATION', intervalDays: 365, reminderDays: 30, autoSchedule: true },
  { id: '90000000-0000-4000-8000-000000000002', title: 'Кастрация', type: 'CASTRATION', intervalDays: null, autoSchedule: true },
  { id: '90000000-0000-4000-8000-000000000003', title: 'Подпиливание зубов', type: 'TEETH_FLOATING', intervalDays: null, autoSchedule: true },
]
const catalogProcedure = { id: '91000000-0000-4000-8000-000000000001', code: 'VAC-FLU', name: 'Вакцинация против гриппа',
  category: 'Вакцинация', recordType: 'VACCINATION', isActive: true, requiresVet: true, workPauseDays: 2 }
const catalogMedication = { id: '91000000-0000-4000-8000-000000000002', name: 'Вакцина из справочника',
  category: 'Вакцины', isActive: true, rxOnly: true, dopingStatus: 'CHECK' }
const catalogSpecialist = { id: '91000000-0000-4000-8000-000000000003', name: 'Анна Ветрова', role: 'VET',
  phone: '+79991234567', contactNote: 'Связаться с клиникой', isActive: true }
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('horsecrm.access_token', 'cookie-session'); localStorage.setItem('horsecrm.role', 'ADMIN'); localStorage.setItem('horsecrm.email', 'qa@example.com') })
  await page.route('**/api/horses?*', route => route.fulfill({ json: [horse], headers: { 'x-total-count': '1' } }))
  await page.route(`**/api/horses/${horseId}*`, route => route.fulfill({ json: horse }))
  await page.route('**/api/vet/records?*', route => route.fulfill({ json: { data: [seed], total: 1 } }))
  await page.route('**/api/vet/summary*', route => route.fulfill({ json: { overdue: [], next14Days: [], next30Days: [seed], thisMonth: [], restrictedHorses: [] } }))
  await page.route('**/api/vet/templates*', route => route.fulfill({ json: { data: initialTemplates, total: initialTemplates.length } }))
  await page.route('**/api/vet/procedures?*', route => route.fulfill({ json: [catalogProcedure], headers: { 'x-total-count': '1' } }))
  await page.route('**/api/vet/medications?*', route => route.fulfill({ json: [catalogMedication], headers: { 'x-total-count': '1' } }))
  await page.route('**/api/vet-specialists?*', route => route.fulfill({ json: [catalogSpecialist], headers: { 'x-total-count': '1' } }))
  await page.route(`**/api/vet/horses/${horseId}/passport*`, route => route.fulfill({ json: { horse: { ...horse, vetRecords: [seed], vetEvents: [], healthLogs: [] }, generatedAt: '2026-10-18T09:00Z' } }))
})

test('the legacy health log is reachable from veterinary records without a sidebar entry', async ({ page }) => {
  await page.route('**/api/horse-health-logs?*', route => route.fulfill({ json: [
    { id: seed.id, horseId, horse, type: 'FARRIER', occurredAt: seed.performedAt, notes: 'Запись из прежнего журнала' },
  ], headers: { 'x-total-count': '1' } }))
  await page.goto('/vet')
  const legacy = page.getByRole('link', { name: 'Старый журнал здоровья', exact: true })
  await expect(legacy).toBeVisible()
  const sidebar = page.getByRole('complementary')
  const veterinary = sidebar.getByRole('menuitem', { name: /Ветеринария/ })
  if (await veterinary.getAttribute('aria-expanded') !== 'true') await veterinary.click()
  await expect(sidebar.getByRole('link', { name: 'Журнал здоровья', exact: true })).toHaveCount(0)
  await legacy.click()
  await expect(page).toHaveURL(/\/horse-health-logs$/)
  await expect(page.getByRole('main').getByText('Старый журнал здоровья', { exact: true })).toBeVisible()
  await expect(page.getByText('Запись из прежнего журнала', { exact: true })).toBeVisible()
})

test('vet catalogs use drawer editing and write controls follow module access', async ({ page }) => {
  let edited: Record<string, unknown> | undefined
  await page.route(`**/api/vet/procedures/${catalogProcedure.id}`, route => {
    edited = route.request().postDataJSON()
    return route.fulfill({ json: { ...catalogProcedure, ...edited } })
  })
  await page.goto('/vet-procedures')
  await expect(page.getByText(catalogProcedure.name, { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Редактировать позицию' })
  await drawer.getByRole('spinbutton', { name: 'Пауза в работе (дней)' }).fill('3')
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer).toBeHidden()
  expect(edited).toMatchObject({ workPauseDays: 3, code: 'VAC-FLU' })
  expect(edited).not.toHaveProperty('id')
  await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: {
    role: 'ADMIN', modules: [{ module: 'VETERINARY', isEnabled: true, accessLevel: 'READ_ONLY' }],
  } }))
  await page.goto('/vet-medications')
  await expect(page.getByText(catalogMedication.name, { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Добавить', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Редактировать', exact: true })).toHaveCount(0)
})

test('vet record picks catalog entries and lets the backend calculate the pause', async ({ page }) => {
  let record: Record<string, unknown> | undefined
  await page.route('**/api/vet/records', route => {
    record = route.request().postDataJSON()
    return route.fulfill({ status: 201, json: { ...seed, ...record } })
  })
  await page.goto('/vet')
  await page.getByRole('button', { name: 'Добавить ветзапись', exact: true }).click()
  await choose(page, 'Лошадь', 'Валдай')
  await choose(page, 'Процедура из справочника', 'VAC-FLU · Вакцинация против гриппа')
  await choose(page, 'Препарат из справочника', catalogMedication.name)
  await choose(page, 'Специалист из справочника', 'Анна Ветрова · Ветеринарный врач')
  const drawer = page.getByRole('dialog', { name: 'Добавить ветеринарную запись' })
  await drawer.getByLabel('Серия препарата').fill('A-42')
  await drawer.getByRole('checkbox', { name: 'Внесено в ветпаспорт' }).check()
  await drawer.getByRole('button', { name: 'Сохранить ветзапись' }).click()
  await expect(drawer).toBeHidden()
  expect(record).toMatchObject({ procedureId: catalogProcedure.id, medicationId: catalogMedication.id, type: 'VACCINATION',
    specialistId: catalogSpecialist.id, vetName: catalogSpecialist.name, batchNumber: 'A-42', passportEntry: true })
  expect(record).not.toHaveProperty('workPauseUntil')
})

test('both A4 forms preview selected fields and print in the chosen orientation', async ({ page }) => {
  const record = { ...seed, id: '92000000-0000-4000-8000-000000000001', type: 'VACCINATION', specialist: catalogSpecialist.name, catalogSpecialist,
    catalogMedication: { ...catalogMedication, dopingStatus: 'CONTROLLED' }, batchNumber: 'A-42',
    batchExpiresAt: '2027-01-01T10:00Z', workPauseUntil: '2099-01-01T10:00Z', passportEntry: true }
  await page.route(`**/api/vet/horses/${horseId}/passport*`, route => route.fulfill({ json: {
    horse: { ...horse, stallNumber: '5', vetRecords: [record, seed], vetEvents: [], healthLogs: [] },
    generatedAt: '2026-10-18T09:00Z',
  } }))
  await page.route('**/api/stalls/map*', route => route.fulfill({ json: [] }))
  await page.goto('/vet-print')
  const search = page.waitForRequest(request => new URL(request.url()).searchParams.get('q') === 'Вал')
  const horseSelect = page.getByRole('combobox', { name: 'Или выберите лошадь' })
  await horseSelect.click()
  await horseSelect.pressSequentially('Вал')
  await search
  await choose(page, 'Или выберите лошадь', horse.name)
  const sign = page.getByRole('article', { name: 'Табличка на денник' })
  await expect(sign.getByText('Денник № 5')).toBeVisible()
  await expect(sign.getByText(catalogSpecialist.phone)).toBeVisible()
  await page.getByRole('checkbox', { name: 'Контакты', exact: true }).uncheck()
  await expect(sign.getByText(catalogSpecialist.phone)).toHaveCount(0)
  const portraitPdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect(portraitPdf).toMatch(/\/MediaBox \[0 0 59[4-7](?:\.\d+)? 84[0-3](?:\.\d+)?\]/)
  await page.getByRole('radio', { name: 'Веткарта лошади' }).check()
  const card = page.getByRole('article', { name: 'Веткарта лошади' })
  for (const [field, content] of [
    ['Ветеринарные врачи', catalogSpecialist.name], ['Ковали', seed.specialist], ['Серия препарата', 'Серия: A-42'],
    ['Срок годности', 'Годен до 01.01.2027'], ['Допинг-статус', 'Допинг-статус: Контролируемое'],
    ['Пауза в работе', 'Пауза в работе до'], ['Отметка ветпаспорта', 'Внесено в ветпаспорт'],
  ] as const) {
    const text = card.getByText(content).first()
    await expect(text).toBeVisible()
    await page.getByRole('checkbox', { name: field, exact: true }).uncheck()
    await expect(text).toHaveCount(0)
  }
  await page.getByRole('radio', { name: 'Альбомная' }).check()
  await page.emulateMedia({ media: 'print' })
  await expect(card).toHaveCSS('page', 'vetLandscape')
  await expect(card).toBeVisible()
  await expect(page.getByRole('button', { name: 'Печать', exact: true })).toBeHidden()
  await expect(page.locator('.vet-print-controls').first()).toBeHidden()
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect(pdf).toMatch(/\/MediaBox \[0 0 84[0-3](?:\.\d+)? 59[4-7](?:\.\d+)?\]/)
})

test('horse card opens its club stall sign with print access alone', async ({ page }) => {
  let veterinaryAccess = 'READ_ONLY'
  await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: {
    role: 'ADMIN', modules: [
      { module: 'STABLES', isEnabled: true, accessLevel: 'FULL' },
      { module: 'VETERINARY', isEnabled: true, accessLevel: veterinaryAccess },
    ],
  } }))
  await page.route('**/api/settings/club-branding*', route => route.fulfill({ json: { logoUrl: null } }))
  await page.route(`**/api/vet/horses/${horseId}/passport*`, route => route.fulfill({ json: {
    horse: { ...horse, breed: 'Карачаевская', birthYear: 2019, feedingNotes: 'Завтрак: 1,5\nОбед: 2\nУжин: 1,5',
      vetRecords: [], vetEvents: [], healthLogs: [] },
    generatedAt: '2026-10-18T09:00Z',
  } }))
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/horses?horseId=${horseId}`)
  const card = page.getByRole('dialog', { name: 'Карточка лошади' })
  await card.getByRole('button', { name: /Ещё/ }).click()
  const button = card.getByRole('button', { name: 'Печать таблички на денник' })
  await button.click()
  const preview = page.getByRole('dialog', { name: 'Табличка на денник' })
  const sign = preview.getByRole('article', { name: 'Табличка на денник' })
  await expect(preview.getByRole('radio', { name: 'По образцу клуба' })).toBeChecked()
  await expect(sign.locator('.club-stall-sign-details dd')).toHaveText([horse.name, 'Карачаевская', '2019'])
  await expect(sign.locator('.club-stall-sign-meals dd')).toHaveText(['1,5', '2', '1,5'])
  await expect(preview.getByRole('button', { name: 'Печать', exact: true })).toBeEnabled()
  await expect(preview.getByRole('button', { name: 'Загрузить логотип' })).toHaveCount(0)
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect(pdf).toMatch(/\/MediaBox \[0 0 84[0-3](?:\.\d+)? 59[4-7](?:\.\d+)?\]/)
  expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(1)
  await preview.locator('.ant-modal-close').click()
  await expect(card).toBeVisible()
  if (!await button.isVisible()) await card.getByRole('button', { name: /Ещё/ }).click()
  await expect(button).toBeVisible()

  veterinaryAccess = 'HIDDEN'
  await page.reload()
  await expect(card.getByRole('heading', { name: horse.name })).toBeVisible()
  await expect(button).toHaveCount(0)
})

test('club settings saves the shared print logo with the veterinary module disabled', async ({ page }) => {
  const uploadedUrl = '/uploads/6be2bfbc-51cf-4531-9900-8d0b040bc1c7.png'
  const image = Buffer.from(await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]), 'base64')
  let logoUrl: string | null = null
  let veterinaryEnabled = false
  await page.route('**/api/settings/my-permissions*', route => route.fulfill({ json: {
    role: 'ADMIN', modules: [{ module: 'VETERINARY', isEnabled: veterinaryEnabled, accessLevel: 'FULL' }],
  } }))
  await page.route('**/api/settings/club-schedule*', route => route.fulfill({ json: { openTime: '09:00', closeTime: '21:00', daysOfWeekOff: [] } }))
  await page.route(/\/api\/settings\/club-branding(?:\/manage)?(?:\?|$)/, route => {
    if (route.request().method() === 'PATCH') logoUrl = route.request().postDataJSON().logoUrl
    else if (!veterinaryEnabled && !new URL(route.request().url()).pathname.endsWith('/manage')) return route.fulfill({ status: 403 })
    return route.fulfill({ json: { logoUrl } })
  })
  await page.route('**/api/upload/image', route => route.fulfill({ status: 201, json: { url: uploadedUrl } }))
  await page.route(`**${uploadedUrl}`, route => route.fulfill({ body: image, contentType: 'image/png' }))
  await page.goto('/settings')
  await page.getByRole('tab', { name: 'Логотип клуба' }).click()
  await expect(page.getByText('Логотип ещё не загружен')).toBeVisible()
  await page.getByLabel('Файл логотипа клуба').setInputFiles({ name: 'club.png', mimeType: 'image/png', buffer: image })
  await expect(page.getByRole('img', { name: 'Текущий логотип клуба' })).toBeVisible()
  expect(logoUrl).toBe(uploadedUrl)

  veterinaryEnabled = true
  await page.route('**/api/stalls/map*', route => route.fulfill({ json: [] }))
  await page.goto('/vet-print')
  await page.getByRole('radio', { name: 'По образцу клуба' }).check()
  await expect(page.getByRole('article', { name: 'Табличка на денник' }).getByRole('img', { name: 'Логотип клуба' })).toBeVisible()

  await page.goto('/settings?tab=branding')
  await page.getByRole('button', { name: 'Убрать логотип' }).click()
  await expect(page.getByText('Логотип ещё не загружен')).toBeVisible()
  expect(logoUrl).toBeNull()
})

test('club stall sign prints the three meals and stores a shared logo for filled and blank A4 sheets', async ({ page }, info) => {
  const uploadedUrl = '/uploads/b87baad8-38e3-48ae-a7ea-aff91409e6a3.png'
  const image = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 144
    const ctx = canvas.getContext('2d')!
    const gradient = ctx.createLinearGradient(0, 0, 0, 144)
    gradient.addColorStop(0, '#254884')
    gradient.addColorStop(1, '#982d32')
    ctx.fillStyle = gradient
    ctx.beginPath()
    ctx.arc(72, 72, 70, 0, 2 * Math.PI)
    ctx.fill()
    ctx.fillStyle = '#fff'
    ctx.font = 'bold 24px Arial'
    ctx.textAlign = 'center'
    ctx.fillText('КЛУБ', 72, 80)
    return canvas.toDataURL('image/png').split(',')[1]
  }), 'base64')
  let logoUrl: string | null = null
  await page.route('**/api/settings/club-branding*', route => {
    if (route.request().method() === 'PATCH') logoUrl = route.request().postDataJSON().logoUrl
    return route.fulfill({ json: { logoUrl } })
  })
  await page.route('**/api/upload/image', route => {
    expect(route.request().method()).toBe('POST')
    return route.fulfill({ status: 201, json: { url: uploadedUrl } })
  })
  await page.route(`**${uploadedUrl}`, route => route.fulfill({ body: image, contentType: 'image/png' }))
  await page.route('**/api/stalls/map*', route => route.fulfill({ json: [] }))
  await page.route(`**/api/vet/horses/${horseId}/passport*`, route => route.fulfill({ json: {
    horse: { ...horse, breed: 'Карачаевская', birthYear: 2019, feedingNotes: '1,5\n2\n1,5',
      vetRecords: [], vetEvents: [], healthLogs: [] },
    generatedAt: '2026-10-18T09:00Z',
  } }))
  await page.goto('/vet-print')
  await page.getByRole('radio', { name: 'По образцу клуба' }).check()
  await choose(page, 'Или выберите лошадь', horse.name)
  const sign = page.getByRole('article', { name: 'Табличка на денник' })
  await expect(sign.locator('.club-stall-sign-details dd')).toHaveText([horse.name, 'Карачаевская', '2019'])
  await expect(sign.locator('.club-stall-sign-meals dt')).toHaveText(['Завтрак', 'Обед', 'Ужин'])
  await expect(sign.locator('.club-stall-sign-meals dd')).toHaveText(['1,5', '2', '1,5'])
  await page.getByLabel('Файл логотипа клуба').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: image })
  await expect(sign.getByRole('img', { name: 'Логотип клуба' })).toBeVisible()
  expect(logoUrl).toBe(uploadedUrl)
  await sign.screenshot({ path: info.outputPath('club-stall-sign.png') })
  const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1')
  expect(pdf).toMatch(/\/MediaBox \[0 0 84[0-3](?:\.\d+)? 59[4-7](?:\.\d+)?\]/)
  expect(pdf.match(/\/Type\s*\/Page\b/g)).toHaveLength(1)

  await page.reload()
  await page.getByRole('radio', { name: 'По образцу клуба' }).check()
  await expect(sign.getByRole('img', { name: 'Логотип клуба' })).toBeVisible()
  await expect(sign.locator('.club-stall-sign-meals dd')).toHaveText(['', '', ''])
  await page.getByRole('button', { name: 'Убрать логотип' }).click()
  await expect(sign.getByRole('img', { name: 'Логотип клуба' })).toHaveCount(0)
  expect(logoUrl).toBeNull()
})

test('A4 batch print applies presets, keeps each horse on one page and supports a blank form', async ({ page }) => {
  const secondId = '3b241101-e2bb-4255-8caf-4136c566a963'
  const secondOwnerId = '3b241101-e2bb-4255-8caf-4136c566a965'
  const secondHorse = { ...horse, id: secondId, name: 'Ладога', ownerId: secondOwnerId }
  const active = { ...seed, type: 'VACCINATION', catalogSpecialist, workPauseUntil: '2099-01-01T10:00Z',
    nextDueDate: null, nextDueAt: '2099-03-01T09:00Z', catalogMedication: { ...catalogMedication, dopingStatus: 'CONTROLLED' } }
  const farrier = { ...seed, id: '93000000-0000-4000-8000-000000000001',
    catalogSpecialist: { ...catalogSpecialist, name: 'Павел Коваль', role: 'FARRIER', phone: '+79991234568' } }
  const expired = { ...seed, horseId: secondId, workPauseUntil: '2020-01-01T00:00Z' }
  const history = Array.from({ length: 60 }, (_, index) => ({ ...expired, id: `history-${index}` }))
  const passport = (entry: typeof horse, vetRecords: unknown[]) => ({
    horse: { ...entry, vetRecords, vetEvents: [], healthLogs: [] }, generatedAt: '2026-10-18T09:00Z',
  })
  await page.route('**/api/horses?*', route => route.fulfill({ json: [horse, secondHorse], headers: { 'x-total-count': '2' } }))
  await page.route('**/api/vet/records?*', route => route.fulfill({ json: { data: [active, expired], total: 2 } }))
  await page.route(`**/api/vet/horses/${horseId}/passport*`, route => route.fulfill({ json: passport(horse, [active, farrier]) }))
  await page.route(`**/api/vet/horses/${secondId}/passport*`, route => route.fulfill({ json: passport(secondHorse, history) }))
  await page.route(`**/api/clients/${secondOwnerId}`, route => route.fulfill({ json: { name: 'Алексей Орлов', phone: '+79991234570' } }))
  await page.route('**/api/stalls/map*', route => route.fulfill({ json: [{
    id: '3b241101-e2bb-4255-8caf-4136c566a964', horseId, number: '5', zone: 'MAIN', warnings: [],
    horse: { ...horse, owner: { name: 'Ольга Соколова', phone: '+79991234569' } },
  }] }))
  await page.goto('/vet-print')
  const sheets = page.locator('.vet-print-root')
  const pdfPageCount = async () => ((await page.pdf({ preferCSSPageSize: true })).toString('latin1').match(/\/Type\s*\/Page\b/g) ?? []).length
  await expect(sheets).toHaveCount(1)
  await expect(sheets.getByText('Кличка', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Выбрать всех' }).click()
  await expect(sheets).toHaveCount(2)
  await expect(sheets.nth(1).getByRole('heading', { name: 'Ладога' })).toBeVisible()
  await expect(sheets.nth(1).getByText('+79991234570', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Ветврач', exact: true }).click()
  await expect(sheets.first().getByText(catalogSpecialist.phone).first()).toBeVisible()
  await expect(sheets.first().getByText('+79991234568').first()).toBeVisible()
  await expect(sheets.first().getByText('Чип: Не указан', { exact: false })).toBeVisible()
  await expect(sheets.nth(1).locator('tbody tr')).toHaveCount(60)
  expect(await pdfPageCount()).toBe(2)
  await page.getByRole('radio', { name: 'Альбомная' }).check()
  expect(await pdfPageCount()).toBe(2)
  await page.emulateMedia({ media: 'print' })
  expect(await sheets.evaluateAll(elements => elements.every(sheet =>
    (sheet.firstElementChild?.getBoundingClientRect().bottom ?? Infinity) <= sheet.getBoundingClientRect().bottom + 1
  ))).toBe(true)
  await page.emulateMedia({ media: 'screen' })

  await page.getByRole('button', { name: 'Конюх', exact: true }).click()
  await expect(page.getByRole('checkbox', { name: 'Допинг-статус', exact: true })).not.toBeChecked()
  await expect(sheets.first().getByRole('link', { name: 'Карточка лошади в CRM' })).toHaveAttribute('href', `${new URL(page.url()).origin}/horses?horseId=${horseId}`)
  await expect(sheets.first().locator('.vet-print-qr svg')).toBeVisible()
  await expect(sheets.first().locator('.vet-print-qr svg path[fill="#000000"]')).toHaveCount(1)
  await expect(sheets.first().locator('.vet-print-qr')).toHaveCSS('border-top-width', '16px')
  await expect(sheets.first().locator('.vet-print-pause strong')).toHaveText('01.01.2099, 13:00')
  await expect(sheets.first().locator('.vet-print-pause')).toHaveCSS('border-top-style', 'double')
  await page.getByRole('checkbox', { name: 'QR-код карточки лошади' }).uncheck()
  await expect(page.getByText('Пользовательский', { exact: true })).toBeVisible()
  await expect(sheets.first().locator('.vet-print-qr')).toHaveCount(0)
  await page.getByRole('button', { name: 'Только с активной паузой в работе' }).click()
  await expect(sheets).toHaveCount(1)
  await expect(sheets.getByRole('heading', { name: 'Валдай' })).toBeVisible()

  await page.getByRole('button', { name: 'Выезд / Старты' }).click()
  await expect(sheets.getByText('Ольга Соколова', { exact: false })).toBeVisible()
  await expect(sheets.getByText(catalogSpecialist.phone)).toBeVisible()
  await expect(sheets.getByText('01.03.2099', { exact: false })).toBeVisible()
  await expect(sheets.getByRole('heading', { name: 'Допинг-статус препаратов' })).toBeVisible()
  await expect(sheets.getByText('Павел Коваль')).toHaveCount(0)
  await page.getByRole('switch', { name: 'Пустой бланк' }).check()
  await expect(sheets.getByText('Номер паспорта', { exact: true })).toBeVisible()
  await expect(sheets.getByText('Валдай', { exact: false })).toHaveCount(0)
  expect(await pdfPageCount()).toBe(1)
  await page.getByRole('switch', { name: 'Пустой бланк' }).uncheck()
  await expect(sheets.getByRole('heading', { name: /Валдай/ })).toBeVisible()
  await page.getByRole('button', { name: 'Снять выбор' }).click()
  await expect(sheets.getByText('Кличка', { exact: true })).toBeVisible()
})

const scheduledRecord = {
  ...seed,
  specialist: 'Александрова-Константинопольская Алла Викторовна',
  nextDueDate: '2027-11-18T09:00Z',
  dueStatus: 'current',
}

for (const width of [320, 1024, 1440]) {
  test(`vet record deadlines and actions fit at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.route('**/api/vet/records?*', route => route.fulfill({ json: { data: [scheduledRecord], total: 1 } }))
    await page.goto('/vet')

    const journal = page.getByRole('region', { name: 'Ветзаписи' })
    const deadline = journal.getByText('18.11.2027 · Запланировано', { exact: true })
    const specialist = journal.getByText(scheduledRecord.specialist, { exact: true })
    const edit = journal.getByRole('button', { name: 'Редактировать', exact: true })
    await expect(deadline).toBeVisible()
    await expect(specialist).toBeVisible()

    for (const value of [deadline, specialist]) {
      expect(await value.evaluate(element => {
        const cell = element.closest('td, .responsive-record-value')
        if (!cell) return false
        const text = document.createRange()
        text.selectNodeContents(element)
        const bounds = cell.getBoundingClientRect()
        return Array.from(text.getClientRects()).every(rect => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1)
      })).toBe(true)
    }

    if (width === 320) {
      await edit.scrollIntoViewIfNeeded()
    } else {
      const scroll = journal.locator('.ant-table-content')
      await scroll.scrollIntoViewIfNeeded()
      if (width === 1024) {
        expect(await scroll.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true)
      }
      await scroll.evaluate(element => { element.scrollLeft = element.scrollWidth })
    }
    for (const name of ['Редактировать', 'Здоровье', 'Удалить']) {
      await expect(journal.getByRole('button', { name, exact: true })).toBeInViewport({ ratio: 1 })
    }

    await edit.click()
    await expect(page.getByRole('dialog', { name: 'Редактировать ветзапись' })).toBeVisible()
  })
}

test('create and edit a template, then override its values in a veterinary record', async ({ page }) => {
  const templateId = '90000000-0000-4000-8000-000000000004'
  const title = 'Осмотр после въезда'
  let template: Record<string, unknown> | undefined
  let record: Record<string, unknown> | undefined
  const handleTemplate = async (route: Route) => {
    if (route.request().method() === 'GET') return route.fulfill({ json: { data: template ? [template] : [], total: template ? 1 : 0 } })
    template = { ...route.request().postDataJSON(), id: templateId }
    return route.fulfill({ status: route.request().method() === 'POST' ? 201 : 200, json: template })
  }
  await page.route('**/api/vet/templates*', handleTemplate)
  await page.route('**/api/vet/templates/**', handleTemplate)
  await page.route('**/api/vet/records', async route => {
    record = route.request().postDataJSON()
    const updatedHorse = { ...horse, healthStatus: 'QUARANTINE', quarantineUntil: '2026-12-10T09:00:00Z' }
    const item = { ...seed, ...record, horse: updatedHorse }
    await page.route('**/api/vet/records?*', request => request.fulfill({ json: { data: [item], total: 1 } }))
    await route.fulfill({ status: 201, json: item })
  })
  await page.goto('/vet')
  await page.getByRole('tab', { name: 'Шаблоны процедур' }).click()
  await page.getByRole('button', { name: 'Добавить шаблон' }).click()
  const editor = page.getByRole('dialog', { name: 'Новый шаблон' })
  await editor.getByLabel('Название шаблона').fill(title)
  await choose(page, 'Тип процедуры', 'Осмотр')
  await editor.getByRole('spinbutton', { name: 'Интервал повторения, дней' }).fill('90')
  await editor.getByRole('spinbutton', { name: 'Напомнить за, дней' }).fill('14')
  await editor.getByRole('spinbutton', { name: 'Карантин, дней' }).fill('5')
  await editor.getByRole('button', { name: 'Сохранить шаблон' }).click()
  await expect(page.getByText(title, { exact: true })).toBeVisible()
  expect(template).toMatchObject({ title, type: 'EXAMINATION', intervalDays: 90, reminderDays: 14, quarantineDays: 5, autoSchedule: true })
  await page.getByRole('button', { name: 'Редактировать', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Редактировать шаблон' })
  await edit.getByRole('spinbutton', { name: 'Напомнить за, дней' }).fill('9')
  await edit.getByRole('button', { name: 'Сохранить шаблон' }).click()
  await expect(page.getByText('Напоминание за 9 дн.')).toBeVisible()
  await page.getByRole('tab', { name: 'Ветзаписи и паспорт' }).click()
  await page.getByRole('button', { name: 'Добавить ветзапись', exact: true }).click()
  await choose(page, 'Лошадь', 'Валдай')
  await choose(page, 'Шаблон процедуры', title)
  const drawer = page.getByRole('dialog', { name: 'Добавить ветеринарную запись' })
  await expect(drawer.getByLabel('Название процедуры')).toHaveValue(title)
  await expect(drawer.getByRole('spinbutton', { name: 'Интервал повторения, дней' })).toHaveValue('90')
  await expect(drawer.getByRole('spinbutton', { name: 'Напомнить за, дней' })).toHaveValue('9')
  await expect(drawer.getByRole('spinbutton', { name: 'Карантин, дней' })).toHaveValue('5')
  await drawer.getByRole('spinbutton', { name: 'Интервал повторения, дней' }).fill('60')
  await drawer.getByRole('spinbutton', { name: 'Карантин, дней' }).fill('7')
  await drawer.getByRole('checkbox', { name: 'Автоматически создать следующее назначение' }).uncheck()
  await drawer.getByLabel('Врач / коваль / лаборатория').fill('Ветеринар')
  await drawer.getByRole('button', { name: 'Сохранить ветзапись' }).click()
  await expect(page.getByText('Карантин до 10.12.2026', { exact: true })).toBeVisible()
  expect(record).toMatchObject({ templateId, horseId, type: 'EXAMINATION', intervalDays: 60, reminderDays: 9, quarantineDays: 7, autoSchedule: false })
  const day = (value: unknown) => DateTime.fromISO(String(value), { zone: 'Europe/Moscow' }).startOf('day')
  expect(day(record?.nextDueDate).diff(day(record?.performedAt), 'days').days).toBe(60)
})
async function choose(page: Page, label: string, title: string) {
  const combo = page.getByRole('combobox', { name: label, exact: true })
  await combo.focus(); await combo.press('ArrowDown')
  const dropdown = page.locator('.ant-select-dropdown:visible')
  await expect(dropdown).toBeVisible()
  // Keyboard navigation also reaches options outside the virtual list viewport.
  for (let step = 0; step < 20; step++) {
    if (await dropdown.locator('.ant-select-item-option-active').getAttribute('title') === title) {
      await combo.press('Enter')
      if (await combo.getAttribute('aria-expanded') === 'true') await combo.press('Escape')
      await expect(dropdown).toHaveCount(0); return
    }
    await combo.press('ArrowDown')
  }
  throw new Error(`Не найден вариант «${title}»`)
}

for (const [type, label] of [['CASTRATION', 'Кастрация'], ['TEETH_FLOATING', 'Подпиливание зубов']] as const) {
  test(`${label}: create, filter, edit and horse history`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    let saved = { ...seed, type, title: label, nextDueDate: null as string | null }
    let payload: Record<string, unknown> | undefined
    await page.route('**/api/vet/records', async route => {
      payload = route.request().postDataJSON()
      saved = { ...saved, ...payload }
      await page.route('**/api/vet/records?*', r => r.fulfill({ json: { data: [saved], total: 1 } }))
      await route.fulfill({ status: 201, json: saved })
    })
    await page.goto('/vet')
    await page.getByRole('button', { name: 'Добавить ветзапись', exact: true }).click()
    await choose(page, 'Лошадь', 'Валдай'); await choose(page, 'Тип процедуры', label)
    const dialog = page.getByRole('dialog', { name: 'Добавить ветеринарную запись' })
    await expect(dialog.getByText('После сохранения пол лошади в карточке будет автоматически изменён с жеребца на мерина')).toHaveCount(type === 'CASTRATION' ? 1 : 0)
    await choose(page, 'Шаблон процедуры', label)
    if (type === 'TEETH_FLOATING') {
      await dialog.getByLabel('Следующая процедура', { exact: true }).fill('01.01.2099')
      await page.keyboard.press('Enter')
    }
    await dialog.getByLabel('Врач / коваль / лаборатория').fill('Ветеринар')
    await dialog.getByRole('button', { name: 'Сохранить ветзапись' }).click()
    await expect(dialog).toHaveCount(0)
    expect(payload).toMatchObject({ horseId, type, title: label })
    if (type === 'TEETH_FLOATING') expect(payload?.nextDueDate).toBe('2099-01-01T09:00:00.000Z')
    const request = page.waitForRequest(r => new URL(r.url()).searchParams.get('type') === type)
    await choose(page, 'Тип ветзаписи', label); await request
    await page.getByRole('button', { name: 'Редактировать', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Редактировать ветзапись' }).getByRole('combobox', { name: 'Тип процедуры', exact: true })).toBeVisible()
    await expect(page.locator('.ant-drawer:visible').getByText(label, { exact: true }).first()).toBeVisible()
    await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
    await page.route('**/api/bookings/horse-issues?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
    await page.goto('/horses'); await page.getByRole('button', { name: 'Валдай', exact: true }).click()
    await page.getByRole('tab', { name: 'Здоровье и ковка' }).click()
    await expect(page.locator('.ant-timeline').getByText(label, { exact: true }).first()).toBeVisible()
  })
}
test('admin creates a vaccination with automatic deadline; failed save retains values and retry succeeds', async ({ page }) => {
  let payload: Record<string, unknown> | undefined; let count = 0
  await page.route('**/api/vet/records', async route => { payload = route.request().postDataJSON(); count++
    if (count > 1) await page.route('**/api/vet/records?*', r => r.fulfill({ json: { data: [{ id: seed.id, ...payload, horse }], total: 1 } }))
    await route.fulfill(count === 1 ? { status: 503, json: { message: 'Временная ошибка. Повторите сохранение.' } } : { status: 201, json: { id: seed.id, ...payload } }) })
  await page.goto('/vet'); await page.getByRole('button', { name: 'Добавить ветзапись', exact: true }).click()
  await choose(page, 'Лошадь', 'Валдай'); await choose(page, 'Тип процедуры', 'Вакцинация'); await choose(page, 'Шаблон процедуры', 'Грипп + столбняк')
  const dialog = page.getByRole('dialog', { name: 'Добавить ветеринарную запись' })
  await dialog.getByLabel('Врач / коваль / лаборатория').fill('Доктор Петров')
  await dialog.getByLabel('Препарат (свободный текст)').fill('Equilis · серия 123')
  await dialog.getByRole('button', { name: 'Сохранить ветзапись' }).click()
  await expect(dialog.getByText('Внутренняя ошибка сервера. Попробуйте позже')).toBeVisible()
  await expect(dialog.getByLabel('Название процедуры')).toHaveValue('Грипп + столбняк')
  await dialog.getByRole('button', { name: 'Сохранить ветзапись' }).click(); await expect(dialog).toHaveCount(0)
  expect(payload).toMatchObject({ horseId, type: 'VACCINATION', title: 'Грипп + столбняк', specialist: 'Доктор Петров', medication: 'Equilis · серия 123' })
  expect(DateTime.fromISO(payload!.nextDueDate as string, { zone: 'Europe/Moscow' }).startOf('day').diff(DateTime.fromISO(payload!.performedAt as string, { zone: 'Europe/Moscow' }).startOf('day'), 'days').days).toBe(365)
  expect(new Date(payload!.performedAt as string).getTime()).toBeLessThanOrEqual(Date.now())
  await expect(page.getByText('Грипп + столбняк', { exact: true })).toBeVisible()
})

test('saving castration refreshes sex in the open horse card', async ({ page }) => {
  let sex = 'STALLION'
  await page.route(`**/api/horses/${horseId}*`, route => route.fulfill({ json: { ...horse, sex } }))
  await page.route('**/api/bookings/horse-issues?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  await page.route('**/api/vet/records', async route => {
    expect(route.request().postDataJSON().type).toBe('CASTRATION')
    sex = 'GELDING'
    await route.fulfill({ status: 201, json: { ...seed, type: 'CASTRATION' } })
  })
  await page.goto('/horses'); await page.getByRole('button', { name: 'Валдай', exact: true }).click()
  const card = page.getByRole('dialog', { name: 'Карточка лошади' })
  await expect(card.getByText('Жеребец', { exact: true })).toBeVisible()
  await card.getByRole('tab', { name: 'Здоровье и ковка' }).press('Enter')
  await card.getByRole('button', { name: 'Добавить ветзапись', exact: true }).click()
  await choose(page, 'Тип процедуры', 'Кастрация'); await choose(page, 'Шаблон процедуры', 'Кастрация')
  const editor = page.getByRole('dialog', { name: 'Добавить ветеринарную запись' })
  await editor.getByLabel('Врач / коваль / лаборатория').fill('Ветеринар')
  await editor.getByRole('button', { name: 'Сохранить ветзапись' }).click()
  await expect(editor).toHaveCount(0)
  await card.getByRole('tab', { name: 'Обзор', exact: true }).click()
  await expect(card.getByText('Мерин', { exact: true })).toBeVisible()
})
test('admin edits a record and filters with a searchable horse select and Moscow date ranges', async ({ page }) => {
  let patched = false; let filtered = false
  await page.route(`**/api/vet/records/${seed.id}`, route => { patched = true; expect(route.request().postDataJSON().notes).toBe('Без нагрузки 3 дня'); return route.fulfill({ json: seed }) })
  await page.goto('/vet'); await page.getByRole('button', { name: 'Редактировать', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Редактировать ветзапись' }); await dialog.getByLabel('Комментарий / ограничения нагрузки').fill('Без нагрузки 3 дня')
  await dialog.getByRole('button', { name: 'Сохранить ветзапись' }).click(); await expect(dialog).toHaveCount(0); expect(patched).toBe(true)
  await page.route('**/api/vet/records?*', route => { const params = new URL(route.request().url()).searchParams; if (params.get('horseId') === horseId && params.get('type') === 'FARRIER') filtered = true; return route.fulfill({ json: { data: [], total: 0 } }) })
  await choose(page, 'Тип ветзаписи', 'Ковка / расчистка'); await choose(page, 'Лошадь в ветжурнале', 'Валдай')
  await expect.poll(() => filtered).toBe(true); await expect(page.getByText('Записей пока нет')).toBeVisible()
})
test('quarantine updates availability and summary badge; passport exposes full print layout and JSON download', async ({ page }) => {
  let healthPayload: unknown
  await page.route(`**/api/vet/horses/${horseId}/health-status`, async route => { healthPayload = route.request().postDataJSON()
    await page.route('**/api/vet/summary*', r => r.fulfill({ json: { overdue: [], next14Days: [], next30Days: [], thisMonth: [], restrictedHorses: [{ ...horse, healthStatus: 'QUARANTINE' }] } }))
    await route.fulfill({ json: { ...horse, healthStatus: 'QUARANTINE', status: 'quarantine', isUnavailable: true } }) })
  await page.goto('/vet'); await page.getByRole('button', { name: 'Здоровье', exact: true }).click(); await choose(page, 'Состояние здоровья', 'Карантин')
  await page.getByRole('button', { name: 'Сохранить здоровье' }).click()
  await expect(page.getByRole('button', { name: 'Валдай · Карантин' })).toBeVisible(); expect(healthPayload).toEqual({ healthStatus: 'QUARANTINE', quarantineUntil: null })
  await page.getByRole('button', { name: 'Валдай · Карантин' }).click()
  const passport = page.getByRole('dialog', { name: 'Ветеринарная карта' }); await expect(passport.getByText('Ветеринарная карта: Валдай')).toBeVisible()
  await expect(passport.getByRole('cell', { name: 'Иван Коваль' })).toBeVisible()
  const download = page.waitForEvent('download'); await passport.getByRole('button', { name: 'Экспорт JSON' }).click(); expect((await download).suggestedFilename()).toContain(horseId)
  await page.emulateMedia({ media: 'print' }); await expect(page.locator('.vet-print-root')).toBeVisible(); await expect(page.locator('#root')).toBeHidden()
  await page.screenshot({ path: 'test-results/vet-passport-print.png', fullPage: true })
})
test('mobile keyboard flow, dark theme, reduced motion and dirty cancellation preserve a draft', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' })
  await page.goto('/vet'); await expect(page.getByText('Плановая расчистка', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Добавить ветзапись', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Добавить ветеринарную запись' }); await dialog.getByLabel('Название процедуры').fill('Длинное описание обследования лошади')
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog', { name: 'Закрыть без сохранения?' })).toBeVisible(); await page.getByRole('button', { name: 'Продолжить заполнение' }).click()
  await expect(dialog.getByLabel('Название процедуры')).toHaveValue('Длинное описание обследования лошади')
  await page.screenshot({ path: 'test-results/vet-mobile-form.png', fullPage: true })
})
test('loading and failed journal offer recovery; stable workers cannot see write controls', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('horsecrm.role', 'STABLE_WORKER'))
  await page.route('**/api/settings/access/me*', route => route.fulfill({ json: { role: 'STABLE_WORKER', permissions: { healthRead: true, healthWrite: true, boardingAccess: true } } }))
  await page.route('**/api/vet/records?*', route => route.fulfill({ status: 503, json: { message: 'Сервер недоступен' } }))
  await page.goto('/vet'); await expect(page.getByText('Не удалось загрузить журнал')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Добавить ветзапись', exact: true })).toHaveCount(0)
  await page.route('**/api/vet/records?*', route => route.fulfill({ json: { data: [seed], total: 1 } })); await page.getByRole('button', { name: 'Повторить', exact: true }).click()
  await expect(page.getByText('Плановая расчистка', { exact: true })).toBeVisible(); await expect(page.getByRole('button', { name: 'Редактировать', exact: true })).toHaveCount(0)
})

test('mass vaccination submits an atomic batch and admin deletion requires confirmation', async ({ page }) => {
  let batch: unknown; let deleted = false
  await page.route('**/api/vet/records/batch', route => { batch = route.request().postDataJSON(); return route.fulfill({ status: 201, json: { data: [seed], total: 1 } }) })
  await page.goto('/vet'); await page.getByRole('button', { name: 'Добавить ветзапись', exact: true }).click()
  await choose(page, 'Режим записи', 'Массовая вакцинация / глистогон'); await choose(page, 'Лошади', 'Валдай')
  await choose(page, 'Шаблон процедуры', 'Грипп + столбняк')
  const dialog = page.getByRole('dialog', { name: 'Добавить ветеринарную запись' }); await dialog.getByLabel('Врач / коваль / лаборатория').fill('Врач')
  await dialog.getByRole('button', { name: 'Сохранить ветзапись' }).click(); await expect(dialog).toHaveCount(0)
  expect(batch).toMatchObject({ horseIds: [horseId], type: 'VACCINATION', title: 'Грипп + столбняк' }); expect(batch).not.toHaveProperty('horseId')
  await page.route(`**/api/vet/records/${seed.id}`, async route => { expect(route.request().method()).toBe('DELETE'); deleted = true
    await page.route('**/api/vet/records?*', r => r.fulfill({ json: { data: [], total: 0 } })); await route.fulfill({ json: seed }) })
  await page.getByRole('button', { name: 'Удалить', exact: true }).click(); expect(deleted).toBe(false)
  await page.getByRole('dialog', { name: 'Удалить «Плановая расчистка»?' }).getByRole('button', { name: 'Удалить', exact: true }).click()
  await expect(page.getByText('Записей пока нет')).toBeVisible(); expect(deleted).toBe(true)
})

test('horse card displays the health timeline and passport without requesting an invalid UUID', async ({ page }) => {
  await page.route('**/api/bookings/horse-issues?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  await page.goto('/horses'); await page.getByRole('button', { name: 'Валдай', exact: true }).click(); await page.getByRole('tab', { name: 'Здоровье и ковка' }).click()
  await expect(page.locator('.ant-timeline').getByText('Плановая расчистка', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Ветпаспорт / печать' }).click(); await expect(page.getByRole('dialog', { name: 'Ветеринарная карта' }).getByText('Ветеринарная карта: Валдай')).toBeVisible()
})

test('completes a named appointment and shows its updated reminder in the journal', async ({ page }) => {
  const appointment = {
    id: '5b241101-e2bb-4255-8caf-4136c566a962', horseId, horse, type: 'shoeing', title: seed.title,
    source: 'record', status: 'overdue', eventDate: '2026-03-01T09:00:00Z', nextDueDate: null,
  }
  let completed = false
  await page.route('**/api/vet/upcoming?*', route => route.fulfill({ json: {
    data: completed ? [] : [appointment], total: completed ? 0 : 1,
  } }))
  await page.route('**/api/vet/summary*', route => route.fulfill({ json: {
    reminders: { overdue: completed ? [] : [appointment], next14Days: [], next30Days: [], thisMonth: [] },
    restrictedHorses: [],
  } }))
  await page.route('**/api/vet/records?*', route => route.fulfill({ json: {
    data: [{ ...seed, dueStatus: completed ? 'completed' : 'overdue' }], total: 1,
  } }))
  await page.route(`**/api/vet/events/${appointment.id}/complete`, route => {
    expect(route.request().postDataJSON()).toMatchObject({ performedBy: 'Дежурный коваль', nextDueDate: null })
    completed = true
    return route.fulfill({ json: { ...appointment, status: 'completed' } })
  })

  await page.goto('/vet')
  await page.getByRole('button', { name: 'Просрочено 1' }).click()
  await expect(page.getByText('Плановая расчистка', { exact: true })).toHaveCount(2)
  await page.getByRole('tab', { name: 'Календарь назначений' }).click()
  await expect(page.getByText('Из ветжурнала', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Отметить выполнение', exact: true }).click()
  const form = page.getByRole('dialog', { name: /Выполнить.*Плановая расчистка/ })
  await form.getByLabel('Ветеринар / коваль').fill('Дежурный коваль')
  await form.getByRole('button', { name: 'Без следующей даты' }).click()
  await form.getByRole('button', { name: 'Отметить выполнение', exact: true }).click()
  await expect(form).toHaveCount(0)
  await expect(page.getByText('Записей пока нет')).toBeVisible()
  await page.getByRole('tab', { name: 'Ветзаписи и паспорт' }).click()
  await expect(page.getByRole('button', { name: 'Просрочено 0' })).toBeVisible()
  await expect(page.getByText(/Следующая выполнена/)).toBeVisible()
})
