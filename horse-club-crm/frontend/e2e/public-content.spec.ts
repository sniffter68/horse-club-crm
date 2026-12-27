import { serveBrowserModule } from './serveBrowserModule'
import { expect, test } from './fixtures'

const uploadedPhoto = '/uploads/65ecf169-6c22-4e89-8baf-ddc3399da7ad.png'
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAE0lEQVR4nGMs8rFkgAEmOAsvBwAxewD/Xm6DKwAAAABJRU5ErkJggg==', 'base64')

test('phone photos are resized and encoded before uploading', async ({ page }) => {
  await serveBrowserModule(page, 'imageOptimization')
  await page.goto('/login')
  const result = await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 2400; canvas.height = 3200
    const context = canvas.getContext('2d')!
    const gradient = context.createLinearGradient(0, 0, 2400, 3200)
    gradient.addColorStop(0, '#724c39'); gradient.addColorStop(1, '#e4dad0')
    context.fillStyle = gradient; context.fillRect(0, 0, 2400, 3200)
    const input = await new Promise<Blob>(resolve => canvas.toBlob(blob => resolve(blob!), 'image/png'))
    const modulePath = '/src/imageOptimization.ts'
    const { optimizeCatalogImage } = await import(/* @vite-ignore */ modulePath)
    const output = await optimizeCatalogImage(new File([input], 'phone.png', { type: 'image/png' }), new AbortController().signal)
    const bitmap = await createImageBitmap(output)
    const dimensions = [bitmap.width, bitmap.height]
    bitmap.close()
    return { type: output.type, input: input.size, size: output.size, dimensions }
  })
  expect(result.type).toBe('image/webp')
  expect(result.size).toBeLessThan(result.input)
  expect(result.dimensions).toEqual([1200, 1600])
})

for (const resource of ['horses', 'trainers', 'services']) {
  test(`${resource}: upload preview, validation, failure recovery and persistence`, async ({ page }) => {
    await page.setViewportSize({ width: resource === 'horses' ? 390 : 1280, height: 900 })
    await page.addInitScript(() => {
      localStorage.setItem('horsecrm.access_token', 'cookie-session')
      localStorage.setItem('horsecrm.role', 'ADMIN')
      localStorage.setItem('horsecrm.email', 'qa@example.com')
    })
    let saved: Record<string, unknown> = { id: '00000000-0000-4000-8000-000000000801', name: 'Фото', title: 'Фото', imageUrl: uploadedPhoto, baseRate: 0,
      price: 100, durationMinutes: 60, maxCapacity: 1, serviceDirection: 'allowIndividual', cancellationWindowHours: 24, allowMembership: true,
      maxRiderWeight: 85, maxDailyMinutes: 240, minRestMinutes: 15, maxDailyLoad: 480, maxParallelLessons: 4, isPublic: true, order: 0 }
    const trainer = resource === 'trainers'
    const photoLabel = trainer ? 'Фото (ссылка)' : 'Ссылка на фото'
    const editor = page.getByRole('dialog', { name: 'Редактирование сотрудника: Фото' })
    const openEditor = async () => {
      if (!trainer) return page.goto(`/${resource}/edit/00000000-0000-4000-8000-000000000801`)
      await page.goto('/trainers')
      await page.getByRole('button', { name: 'Фото', exact: true }).click()
      await page.getByRole('dialog', { name: 'Карточка тренера' }).getByRole('button', { name: 'Редактировать' }).click()
      await expect(editor).toBeVisible()
    }
    const expectSaved = async () => {
      if (trainer) {
        await expect(editor).toBeHidden()
        await expect(page).toHaveURL(/\/staff\?role=TRAINER$/)
      } else await expect(page).toHaveURL(new RegExp(`/${resource}(\\?.*)?$`))
    }
    let failUpload = true
    let release: (() => void) | undefined
    let uploadStarted = false
    await page.route('**/uploads/*', route => route.fulfill({ contentType: 'image/png', body: png }))
    await page.route(/\/api\//, async route => {
      const req = route.request()
      if (/\/api\/(settings\/(my-permissions|access\/me)|cashbox\/summary)/.test(req.url())) return route.fallback()
      if (trainer && new URL(req.url()).pathname === '/api/staff') {
        return route.fulfill({ json: { data: [{ id: saved.id, fullName: 'Фото', roleTitle: 'Тренер', isActive: true, shifts: [],
          userId: '00000000-0000-4000-8000-000000000802', user: { role: 'TRAINER', trainerId: '00000000-0000-4000-8000-000000000803',
            trainer: { ...saved, payScheme: 'PERCENT', commissionPercent: 30 } } }], total: 1 } })
      }
      if (req.url().endsWith('/upload/image')) {
        uploadStarted = true
        expect(req.headers()['content-type']).toContain('multipart/form-data; boundary=')
        if (failUpload) return route.fulfill({ status: 400, json: { message: 'Неверное изображение' } })
        await new Promise<void>(resolve => { release = resolve })
        return route.fulfill({ status: 201, json: { url: uploadedPhoto } })
      }
      if (['POST', 'PATCH'].includes(req.method())) {
        if (trainer) {
          expect(req.method()).toBe('PATCH')
          expect(new URL(req.url()).pathname).toBe('/api/staff/' + saved.id)
        }
        saved = { ...saved, ...req.postDataJSON() }
        return route.fulfill({ json: saved })
      }
      return route.fulfill({ json: req.url().split('?')[0].endsWith(`/${resource}/00000000-0000-4000-8000-000000000801`) ? saved : [], headers: { 'x-total-count': '0' } })
    })
    await openEditor()
    await expect(page.getByAltText('Предпросмотр фото')).toBeVisible()
    const picker = page.getByLabel('Выбрать фото', { exact: true })
    await picker.setInputFiles({ name: 'bad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') })
    await expect(page.getByRole('alert').filter({ hasText: 'Выберите изображение' })).toBeVisible()
    expect(uploadStarted).toBe(false)
    await picker.setInputFiles({ name: 'large.png', mimeType: 'image/png', buffer: Buffer.alloc(5 * 1024 * 1024 + 1) })
    await expect(page.getByText('Выберите непустой файл размером до 5 МБ')).toBeVisible()
    const file = { name: 'photo.png', mimeType: 'image/png', buffer: png }
    await picker.setInputFiles(file)
    await expect(page.getByTestId('image-upload-error')).toHaveText('Неверное изображение')
    await expect(page.getByLabel(photoLabel, { exact: true })).toHaveValue(uploadedPhoto)
    failUpload = false
    await picker.setInputFiles(file)
    await expect(page.getByRole('button', { name: 'Сохранить', exact: true })).toBeDisabled()
    await expect.poll(() => !!release).toBe(true)
    release!()
    await expect(page.getByText('Фото «photo.png» загружено. Сохраните карточку.')).toBeVisible()
    await expect(page.getByAltText('Предпросмотр фото')).toHaveAttribute('src', uploadedPhoto)
    await page.getByAltText('Предпросмотр фото').scrollIntoViewIfNeeded()
    await page.screenshot({ path: test.info().outputPath(`${resource}-upload.png`) })
    // The button remains usable with the keyboard; cancelling preserves the photo.
    if (resource === 'horses') {
      const chooseFile = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Загрузить фото', exact: true }).focus()
      await page.keyboard.press('Enter')
      const fileChooser = await chooseFile
      release = undefined
      await fileChooser.setFiles(file)
      await expect.poll(() => !!release).toBe(true)
      await page.getByRole('button', { name: 'Отменить загрузку' }).click()
      release!()
      await expect(page.getByText('Загрузка отменена', { exact: true })).toBeVisible()
      await expect(page.getByLabel(photoLabel, { exact: true })).toHaveValue(uploadedPhoto)
    }
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
    await expectSaved()
    expect(saved.imageUrl).toBe(uploadedPhoto)
    await openEditor()
    await expect(page.getByAltText('Предпросмотр фото')).toBeVisible()
    await page.getByLabel(photoLabel, { exact: true }).clear()
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
    await expectSaved()
    expect(saved.imageUrl).toBeNull()
  })
}

for (const resource of ['horses', 'trainers', 'services']) {
  test(`${resource}: create/edit publication fields preserve values and support clearing`, async ({ page }) => {
    await page.setViewportSize({ width: resource === 'horses' ? 390 : 1280, height: 900 })
    await page.addInitScript(() => {
      localStorage.setItem('horsecrm.access_token', 'cookie-session')
      localStorage.setItem('horsecrm.role', 'ADMIN')
      localStorage.setItem('horsecrm.email', 'qa@example.com')
    })
    const trainer = resource === 'trainers'
    const publication = page.getByLabel(trainer ? 'Показывать на сайте и в записи ВК' : 'Отображать на сайте')
    const photo = page.getByLabel(trainer ? 'Фото (ссылка)' : 'Ссылка на фото', { exact: true })
    let saved: Record<string, unknown> = {}
    await page.route(/\/api\//, async route => {
      const req = route.request()
      if (/\/api\/(settings\/(my-permissions|access\/me)|cashbox\/summary)/.test(req.url())) return route.fallback()
      if (trainer && new URL(req.url()).pathname === '/api/staff' && req.method() === 'GET') {
        const data = saved.id ? [{ ...saved, userId: '00000000-0000-4000-8000-000000000802', isActive: true, shifts: [],
          user: { role: 'TRAINER', trainerId: '00000000-0000-4000-8000-000000000803', trainer: { ...saved, role: saved.publicRole, order: saved.publicOrder } } }] : []
        return route.fulfill({ json: { data, total: data.length } })
      }
      if (['POST', 'PATCH'].includes(req.method())) {
        saved = { ...saved, ...req.postDataJSON(), id: '00000000-0000-4000-8000-000000000801' }
        return route.fulfill({ json: saved })
      }
      return route.fulfill({ json: req.url().split('?')[0].endsWith(`/${resource}/00000000-0000-4000-8000-000000000801`) ? saved : [], headers: { 'x-total-count': '0' } })
    })
    if (trainer) {
      await page.goto('/trainers')
      await page.getByRole('button', { name: '+ Добавить сотрудника' }).click()
      await page.getByRole('combobox', { name: 'Роль', exact: true }).press('ArrowDown')
      await page.locator('.ant-select-item-option-content').filter({ hasText: /^Тренер$/ }).click()
    } else await page.goto(`/${resource}/new`)
    if (trainer) {
      await expect(publication).not.toBeChecked()
      await publication.click()
    }
    await expect(publication).toBeChecked()
    await page.getByRole('textbox', { name: resource === 'horses' ? 'Кличка' : resource === 'trainers' ? 'ФИО' : 'Название', exact: true }).fill('Публичная карточка')
    await publication.uncheck()
    await photo.fill('javascript:bad')
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
    if (trainer) await expect(page.getByRole('dialog', { name: 'Добавить сотрудника' })).toBeVisible()
    else await expect(page).toHaveURL(new RegExp(`/${resource}/new`))
    await photo.fill('https://example.com/photo.jpg')
    await page.getByLabel(trainer ? 'Короткое описание' : 'Описание для сайта', { exact: true }).fill('Описание из CRM')
    await page.getByLabel('Направление / роль на сайте', { exact: true }).fill('Обучение')
    await page.getByLabel('Порядок на сайте', { exact: true }).fill('3')
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
    if (trainer) await expect(page.getByRole('dialog', { name: /сотрудника/ })).toBeHidden()
    else await expect(page).toHaveURL(new RegExp(`/${resource}(\\?.*)?$`))
    expect(saved).toMatchObject({ isPublic: false, imageUrl: 'https://example.com/photo.jpg', description: 'Описание из CRM', ...(trainer ? { role: 'TRAINER', publicRole: 'Обучение', publicOrder: 3 } : { role: 'Обучение', order: 3 }) })
    if (trainer) {
      await page.getByRole('button', { name: 'Публичная карточка', exact: true }).click()
      await page.getByRole('button', { name: 'Редактировать', exact: true }).click()
    } else await page.goto(`/${resource}/edit/00000000-0000-4000-8000-000000000801`)
    await expect(publication).not.toBeChecked()
    await expect(photo).toHaveValue('https://example.com/photo.jpg')
    if (trainer) {
      await expect(page.getByLabel('Направление / роль на сайте', { exact: true })).toHaveValue('Обучение')
      await expect(page.getByLabel('Порядок на сайте', { exact: true })).toHaveValue('3')
    }
    await photo.scrollIntoViewIfNeeded()
    await page.screenshot({ path: test.info().outputPath(`${resource}-publication.png`) })
    await photo.clear()
    await publication.check()
    await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
    if (trainer) await expect(page.getByRole('dialog', { name: /сотрудника/ })).toBeHidden()
    else await expect(page).toHaveURL(new RegExp(`/${resource}(\\?.*)?$`))
    expect(saved).toMatchObject({ isPublic: true, imageUrl: null })
  })
}
