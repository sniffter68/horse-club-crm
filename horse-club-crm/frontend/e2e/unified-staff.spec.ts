import { test, expect } from './fixtures'

const uploadedPhoto = '/uploads/65ecf169-6c22-4e89-8baf-ddc3399da7ad.png'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAE0lEQVR4nGMs8rFkgAEmOAsvBwAxewD/Xm6DKwAAAABJRU5ErkJggg==', 'base64')

for (const width of [390, 1440]) test(`unified trainer form saves all fields once at ${width}px`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 900 })
  await page.addInitScript(() => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.role', 'ADMIN')
    localStorage.setItem('horsecrm.email', 'qa@example.com')
  })
  await page.route('**/api/staff?*', route => route.fulfill({ json: { data: [], total: 0 } }))
  await page.route('**/api/staff/candidates', route => route.fulfill({ json: [] }))
  await page.route('**/api/trainers?*', route => route.fulfill({ json: [], headers: { 'x-total-count': '0' } }))
  const requests: Record<string, unknown>[] = []
  let releaseUpload: (() => void) | undefined
  await page.route('**/uploads/*', route => route.fulfill({ contentType: 'image/png', body: png }))
  await page.route('**/api/upload/image', async route => {
    expect(route.request().headers()['content-type']).toContain('multipart/form-data; boundary=')
    await new Promise<void>(resolve => { releaseUpload = resolve })
    return route.fulfill({ status: 201, json: { url: uploadedPhoto } })
  })
  await page.route('**/api/staff', route => {
    requests.push(route.request().postDataJSON() as Record<string, unknown>)
    return route.fulfill({ status: 201, json: { id: '11111111-1111-4111-8111-111111111111' } })
  })
  await page.goto('/trainers')
  await expect(page).toHaveURL(/\/staff\?role=TRAINER$/)
  if (width === 390) await page.getByRole('button', { name: /^Фильтры/ }).click()
  await expect(page.getByRole('button', { name: 'Тренеры', exact: true })).toHaveAttribute('aria-pressed', 'true')
  if (width === 390) await page.getByRole('button', { name: /^Фильтры/ }).click()
  await page.getByRole('button', { name: '+ Добавить сотрудника', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Добавить сотрудника', exact: true })
  await expect(drawer.getByRole('heading', { name: 'Направления и витрина', exact: true })).toHaveCount(0)
  await drawer.getByRole('textbox', { name: 'ФИО', exact: true }).fill('Анна Иванова')
  await drawer.getByRole('combobox', { name: 'Роль', exact: true }).focus()
  await page.keyboard.press('ArrowDown')
  await page.locator('.ant-select-dropdown:visible').getByText('Тренер', { exact: true }).click()
  await expect(drawer.getByRole('heading', { name: 'Ставка и зарплата', exact: true })).toBeVisible()
  await drawer.getByRole('switch', { name: 'Доступ в CRM', exact: true }).click()
  await drawer.getByRole('textbox', { name: 'Email', exact: true }).fill('anna@example.com')
  await drawer.getByLabel('Временный пароль', { exact: true }).fill('temporary-123')
  await drawer.getByRole('textbox', { name: 'VK ID или ссылка на страницу', exact: true }).fill('12345')
  await drawer.getByRole('switch', { name: 'Групповые занятия', exact: true }).click()
  await drawer.getByRole('switch', { name: 'Показывать на сайте и в записи ВК', exact: true }).click()
  await drawer.getByRole('textbox', { name: 'Короткое описание', exact: true }).fill('Тренер по выездке')
  if (width === 1440) {
    await drawer.getByLabel('Выбрать фото', { exact: true }).setInputFiles({ name: 'trainer.png', mimeType: 'image/png', buffer: png })
    await expect.poll(() => !!releaseUpload).toBe(true)
    await expect(drawer.getByRole('button', { name: 'Сохранить', exact: true })).toBeDisabled()
    releaseUpload!()
    await expect(drawer.getByAltText('Предпросмотр фото')).toHaveAttribute('src', uploadedPhoto)
    await expect(drawer.getByLabel('Фото (ссылка)', { exact: true })).toHaveValue(uploadedPhoto)
  } else {
    await drawer.getByRole('textbox', { name: 'Фото (ссылка)', exact: true }).fill('https://example.com/anna.jpg')
  }
  await drawer.getByRole('combobox', { name: 'Схема расчёта', exact: true }).focus()
  await page.keyboard.press('ArrowDown')
  await expect(page.locator('.ant-select-dropdown:visible').getByText('Фикс за занятие', { exact: true })).toBeVisible()
  await page.screenshot({ path: info.outputPath(`unified-staff-select-${width}.png`), animations: 'disabled' })
  await page.locator('.ant-select-dropdown:visible').getByText('Фикс за занятие', { exact: true }).click()
  await drawer.getByRole('spinbutton', { name: 'Ставка за занятие (₽)', exact: true }).fill('850')
  await expect(page.locator('.ant-select-dropdown:visible')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath(`unified-staff-${width}.png`), animations: 'disabled' })
  expect(await drawer.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer).toBeHidden()
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ fullName: 'Анна Иванова', role: 'TRAINER', createCrmAccess: true,
    email: 'anna@example.com', temporaryPassword: 'temporary-123', vkId: '12345', allowGroup: false,
    isPublic: true, description: 'Тренер по выездке', imageUrl: width === 1440 ? uploadedPhoto : 'https://example.com/anna.jpg', payScheme: 'FIXED', fixedPay: 850 })
})

test('existing trainer shows uploaded photo and can replace it from the computer', async ({ page }) => {
  const id = '11111111-1111-4111-8111-111111111111'
  const replacement = '/uploads/6be2bfbc-51cf-4531-9900-8d0b040bc1c7.png'
  let person = { id, userId: '22222222-2222-4222-8222-222222222222', fullName: 'Анна Иванова', roleTitle: 'Тренер', isActive: true, shifts: [],
    user: { role: 'TRAINER', crmAccess: true, email: 'anna@example.com', trainerId: '33333333-3333-4333-8333-333333333333',
      trainer: { imageUrl: uploadedPhoto, isPublic: true, payScheme: 'CLUB' } } }
  await page.addInitScript(() => {
    localStorage.setItem('horsecrm.access_token', 'cookie-session')
    localStorage.setItem('horsecrm.role', 'ADMIN')
    localStorage.setItem('horsecrm.email', 'qa@example.com')
  })
  await page.route('**/api/staff?*', route => route.fulfill({ json: { data: [person], total: 1 } }))
  await page.route('**/api/lessons?*', route => route.fulfill({ json: [] }))
  await page.route('**/api/staff/shifts?*', route => route.fulfill({ json: { data: [], total: 0 } }))
  await page.route('**/uploads/*', route => route.fulfill({ contentType: 'image/png', body: png }))
  await page.route('**/api/upload/image', route => route.fulfill({ status: 201, json: { url: replacement } }))
  const requests: Record<string, unknown>[] = []
  await page.route(`**/api/staff/${id}`, route => {
    const data = route.request().postDataJSON() as Record<string, unknown>
    requests.push(data)
    person = { ...person, user: { ...person.user, trainer: { ...person.user.trainer, imageUrl: String(data.imageUrl) } } }
    return route.fulfill({ json: person })
  })
  await page.goto('/trainers')
  await page.getByRole('button', { name: 'Открыть профиль: Анна Иванова' }).click()
  await page.getByRole('dialog', { name: 'Карточка тренера' }).getByRole('button', { name: 'Редактировать', exact: true }).click()
  const drawer = page.getByRole('dialog', { name: 'Редактирование сотрудника: Анна Иванова' })
  await expect(drawer.getByAltText('Предпросмотр фото')).toHaveAttribute('src', uploadedPhoto)
  await drawer.getByLabel('Выбрать фото', { exact: true }).setInputFiles({ name: 'new-photo.png', mimeType: 'image/png', buffer: png })
  await expect(drawer.getByAltText('Предпросмотр фото')).toHaveAttribute('src', replacement)
  await drawer.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(drawer).toBeHidden()
  expect(requests).toHaveLength(1)
  expect(requests[0].imageUrl).toBe(replacement)
  await page.getByRole('button', { name: 'Открыть профиль: Анна Иванова' }).click()
  await page.getByRole('dialog', { name: 'Карточка тренера' }).getByRole('button', { name: 'Редактировать', exact: true }).click()
  await expect(drawer.getByAltText('Предпросмотр фото')).toHaveAttribute('src', replacement)
})
