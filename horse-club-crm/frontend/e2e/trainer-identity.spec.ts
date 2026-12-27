import { test, expect } from './fixtures'

const trainerId = '11111111-1111-4111-8111-111111111111'
const userId = '22222222-2222-4222-8222-222222222222'
for (const width of [1440, 390]) for (const mode of ['create', 'link'] as const) {
  test(`existing trainer ${mode} access at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 844 })
    await page.addInitScript(() => {
      localStorage.setItem('horsecrm.access_token', 'cookie-session')
      localStorage.setItem('horsecrm.role', 'ADMIN')
      localStorage.setItem('horsecrm.email', 'admin@test.local')
    })
    let linked = false, attempts = 0
    const email = 'trainer@test.local', fullName = 'Тренер без логина'
    const candidate = { id: userId, email, role: 'TRAINER', crmAccess: true, trainerId: null }
    const person = { id: '33333333-3333-4333-8333-333333333333', fullName, userId, isActive: true, shifts: [],
      roleTitle: 'Тренер', user: { ...candidate, trainerId, trainer: { commissionPercent: 30, payScheme: 'PERCENT' } } }
    await page.route('**/api/staff?*', route => route.fulfill({ json: { data: linked ? [person] : [], total: Number(linked) } }))
    await page.route('**/api/staff/candidates', route => route.fulfill({ json: mode === 'link' && !linked ? [candidate] : [] }))
    await page.route('**/api/lessons?*', route => route.fulfill({ json: [] }))
    await page.route('**/api/staff/shifts?*', route => route.fulfill({ json: { data: [], total: 0 } }))
    await page.route('**/api/trainers?*', route => route.fulfill({ json: [{ id: trainerId, name: fullName,
      user: linked ? { id: userId, email, crmAccess: true } : null }], headers: { 'x-total-count': '1' } }))
    await page.route('**/api/staff', route => {
      const req = route.request()
      expect(req.method()).toBe('POST')
      attempts++
      const payload = req.postDataJSON()
      expect(payload).toMatchObject({ trainerId, fullName, email, role: 'TRAINER', createCrmAccess: true })
      if (mode === 'create') {
        expect(payload.temporaryPassword).toBe('temporary-password-123')
        expect(payload.userId).toBeUndefined()
      } else {
        expect(payload.userId).toBe(userId)
        expect(payload.temporaryPassword).toBeUndefined()
      }
      if (attempts === 1) return route.fulfill({ status: 409, json: { message: 'Повторите после обновления' } })
      linked = true
      return route.fulfill({ status: 201, json: person })
    })
    await page.goto('/trainers')
    await page.getByRole('button', { name: '+ Добавить сотрудника', exact: true }).click()
    const drawer = page.getByRole('dialog', { name: 'Добавить сотрудника' })
    const access = drawer.getByRole('switch', { name: 'Доступ в CRM' })
    await expect(access).not.toBeChecked()
    if (mode === 'create') {
      await drawer.getByRole('combobox', { name: 'Роль', exact: true }).press('ArrowDown')
      await page.locator('.ant-select-item-option-content').filter({ hasText: /^Тренер$/ }).click()
      await access.click()
      await drawer.getByLabel('Email', { exact: true }).fill(email)
      await drawer.getByLabel('Временный пароль', { exact: true }).fill('temporary-password-123')
    } else {
      await drawer.getByRole('combobox', { name: 'Учетная запись' }).click()
      const option = page.locator('.ant-select-item-option-content').filter({ hasText: email })
      await expect(option).toBeVisible()
      await page.screenshot({ path: info.outputPath(`trainer-account-options-${width}.png`), fullPage: true })
      await option.click()
    }
    await expect(access).toBeChecked()
    await drawer.getByRole('combobox', { name: 'Существующая карточка тренера' }).click()
    await page.getByRole('option', { name: fullName, exact: true }).click()
    await expect(drawer.getByLabel('ФИО', { exact: true })).toHaveValue(fullName)
    await page.screenshot({ path: info.outputPath(`trainer-account-drawer-${mode}-${width}.png`), fullPage: true })
    const submit = drawer.getByRole('button', { name: 'Сохранить', exact: true })
    await submit.click()
    await expect(drawer.getByRole('alert').getByText('Повторите после обновления', { exact: true })).toBeVisible()
    await expect(drawer.getByLabel('Email', { exact: true })).toHaveValue(email)
    await submit.click()
    await expect(drawer).toBeHidden()
    await page.getByRole('button', { name: fullName, exact: true }).click()
    const card = page.getByRole('dialog', { name: 'Карточка тренера' })
    await expect(card.getByRole('button', { name: 'Выдать доступ (создать логин)', exact: true })).toHaveCount(0)
    await card.getByRole('button', { name: 'Редактировать', exact: true }).click()
    const editor = page.getByRole('dialog', { name: 'Редактирование сотрудника: ' + fullName })
    await expect(editor.getByRole('switch', { name: 'Доступ в CRM' })).toBeChecked()
    await expect(editor.getByLabel('Email', { exact: true })).toHaveValue(email)
    await expect(editor.getByRole('combobox', { name: 'Существующая карточка тренера' })).toHaveCount(0)
    expect(attempts).toBe(2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(`trainer-account-${mode}-${width}.png`), fullPage: true })
  })
}
