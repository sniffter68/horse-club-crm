import type { VetPrintKind } from './vet-record-types'

export const fieldLabels = {
  identity: 'Порода, пол и год рождения',
  passport: 'Чип и номер паспорта',
  ownership: 'Тип владения',
  contacts: 'Контакты',
  vets: 'Ветеринарные врачи',
  farriers: 'Ковали',
  clinics: 'Клиники и лаборатории',
  health: 'Состояние здоровья',
  pause: 'Пауза в работе',
  chronic: 'Хронические особенности',
  medication: 'Препарат',
  doping: 'Допинг-статус',
  batch: 'Серия препарата',
  expiry: 'Срок годности',
  passportEntry: 'Отметка ветпаспорта',
  due: 'Следующий срок',
  prevention: 'Профилактика и исследования',
  journal: 'Журнал ветеринарных записей',
  notes: 'Примечания',
  cost: 'Стоимость',
  document: 'Ссылки на документы',
  legacy: 'Ранее внесённые процедуры',
  feeding: 'Рацион кормления',
  qr: 'QR-код карточки лошади',
}

export type PrintField = keyof typeof fieldLabels
export type PrintFields = ReadonlySet<PrintField>
export type StallPrintLayout = 'detailed' | 'club'

const commonFields: PrintField[] = ['identity', 'passport', 'ownership', 'contacts', 'vets', 'farriers', 'clinics',
  'health', 'pause', 'medication', 'doping', 'batch', 'expiry', 'passportEntry', 'notes']

export const fieldsByKind: Record<VetPrintKind, PrintField[]> = {
  stall: [...commonFields, 'feeding', 'qr'],
  passport: [...commonFields, 'chronic', 'prevention', 'journal', 'due', 'cost', 'document', 'legacy', 'qr'],
}

export function defaultPrintFields(kind: VetPrintKind): PrintFields {
  return new Set(fieldsByKind[kind].filter(field => kind === 'stall' ? field !== 'passport' : field !== 'qr' && field !== 'prevention'))
}

export const printPresets = {
  groom: { title: 'Конюх', kind: 'stall', fields: ['contacts', 'vets', 'farriers', 'health', 'pause', 'feeding', 'notes', 'qr'] },
  vet: { title: 'Ветврач', kind: 'passport', fields: [...defaultPrintFields('passport'), 'prevention'] },
  travel: { title: 'Выезд / Старты', kind: 'passport', fields: ['passport', 'contacts', 'vets', 'doping', 'prevention', 'due'] },
} satisfies Record<string, { title: string; kind: VetPrintKind; fields: PrintField[] }>

export type PrintPreset = keyof typeof printPresets
