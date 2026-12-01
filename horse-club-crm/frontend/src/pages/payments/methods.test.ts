import { expect, it } from 'vitest'
import { enabledPaymentMethods } from './methods'

it('lists only enabled methods and keeps terminal distinct from direct account payments', () => {
  const settings = { enableCash: true, enableCardTransfer: true, enableTerminal: false, enableBankAccount: false, terminalAcquiringPercent: 0 }
  expect(enabledPaymentMethods(settings).map(option => option.value)).toEqual(['CASH', 'CARD'])
  expect(enabledPaymentMethods({ ...settings, enableCash: false, enableCardTransfer: false, enableTerminal: true, enableBankAccount: true })
    .map(option => option.value)).toEqual(['TERMINAL', 'BANK_ACCOUNT'])
  expect(enabledPaymentMethods(undefined)).toEqual([])
})
