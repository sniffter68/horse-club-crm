export const channelOptions = [
  { value: 'CASH', label: 'Наличные' },
  { value: 'CARD', label: 'Карта владельца' },
  { value: 'BANK_ACCOUNT', label: 'Расчётный счёт' },
] as const

export type CashChannel = typeof channelOptions[number]['value']
export type ReceiptMethod = CashChannel | 'TERMINAL'
export type PaymentSettings = {
  enableCash: boolean
  enableCardTransfer: boolean
  enableTerminal: boolean
  enableBankAccount: boolean
  terminalAcquiringPercent: number | string
}

export const paymentMethodSettings = [
  { ...channelOptions[0], setting: 'enableCash', description: 'Приход в наличную кассу' },
  { ...channelOptions[1], label: 'Перевод на карту владельца', setting: 'enableCardTransfer', description: 'Приход на карту владельца' },
  { value: 'TERMINAL', label: 'Банковский терминал', setting: 'enableTerminal', description: 'Приход на расчётный счёт за вычетом комиссии' },
  { ...channelOptions[2], setting: 'enableBankAccount', description: 'Перевод по реквизитам или СБП на расчётный счёт' },
] as const

export function enabledPaymentMethods(settings?: PaymentSettings): Array<{ value: ReceiptMethod; label: string }> {
  return paymentMethodSettings.filter(({ setting }) => settings?.[setting]).map(({ value, label }) => ({ value, label }))
}

export const paymentMethods = [
  ...paymentMethodSettings,
  { value: 'CARD_TERMINAL', label: 'Карта (терминал)' },
  { value: 'TRANSFER', label: 'Перевод' },
  { value: 'SBP', label: 'СБП' },
]

export function channelLabel(method: string) {
  return channelOptions.find(option => option.value === (method === 'BANK' || method === 'nonCash' ? 'CARD' : method))?.label ?? 'Не указан'
}
