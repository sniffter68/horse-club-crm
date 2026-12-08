export const zones = { MAIN: 'Основная конюшня', SUMMER: 'Летники', QUARANTINE: 'Карантин' }
export const sexes = { STALLION: 'Жеребец', MARE: 'Кобыла', GELDING: 'Мерин' }
export const statuses = { AVAILABLE: 'Свободен', OCCUPIED: 'Занят', MAINTENANCE: 'На ремонте', QUARANTINE: 'Карантин' }
export interface MapHorse {
  id: string; name: string; sex: keyof typeof sexes | null; birthYear: number | null;
  ownerType: 'club' | 'private'; status: string; feedingNotes: string | null;
  owner?: { name: string; firstName: string; lastName: string; phone: string | null } | null;
}
export interface MapStall {
  id: string; name: string | null; type?: 'STALL' | 'PONY_PEN' | 'SERVICE'; number: string | null; zone: keyof typeof zones; side: 'LEFT' | 'RIGHT';
  position: number | null; status: keyof typeof statuses; horseId: string | null; horse: MapHorse | null;
  notes: string | null; warnings: Array<{ neighborId: string; neighborNumber: string; message: string }>;
  buildingId?: string | null; row?: number; col?: number; rowSpan?: number; colSpan?: number;
  isUnavailable?: boolean; description?: string | null; contracts?: Array<{ status: string }>;
  rowPosition?: number | null;
}
export const feedingMealLabels = ['Завтрак', 'Обед', 'Ужин'] as const
export const feedingNotesLabel = 'Сено, подкормки и особенности'
const feedingNotesHeading = 'Примечания к кормлению:'
const mealAliases: Record<string, string> = { утро: 'завтрак', день: 'обед', вечер: 'ужин' }
export const isFeedingAmount = (value: string) => /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value)

export function serializeFeedingNotes(meals: string[], notes: string) {
  const lines = feedingMealLabels.flatMap((label, index) => {
    const value = meals[index]?.trim()
    if (!value) return []
    return [`${label}: ${isFeedingAmount(value) ? value.replace('.', ',') : value}`]
  })
  if (notes.trim()) lines.push(feedingNotesHeading, notes.trim())
  return lines.join('\n') || null
}

export function feedingRows(notes: string | null) {
  const rows = [...feedingMealLabels, feedingNotesLabel].map(label => ({ label, value: '' }))
  const lines = (notes ?? '').split(/\r?\n/)
  const numericLines = lines.map(line => line.trim()).filter(Boolean)
  if (numericLines.length === feedingMealLabels.length && numericLines.every(isFeedingAmount)) {
    numericLines.forEach((value, index) => { rows[index].value = value })
    return { rows, rest: '' }
  }
  let active = -1
  const rest: string[] = []
  for (const [index, line] of lines.entries()) {
    if (line.trim() === feedingNotesHeading) {
      rows[3].value = [rows[3].value, lines.slice(index + 1).join('\n')].filter(Boolean).join('\n')
      break
    }
    const match = line.match(/^\s*(Утро|Завтрак|День|Обед|Вечер|Ужин|Сено[^:]*|Подкормки[^:]*):\s*(.*)$/i)
    if (match) {
      const label = match[1].toLowerCase()
      active = rows.findIndex(row => row.label.toLowerCase() === (mealAliases[label] ?? label))
      if (active < 0) active = 3
      const prefix = active === 3 && label !== feedingNotesLabel.toLowerCase() ? `${match[1]}: ` : ''
      rows[active].value += (rows[active].value ? '\n' : '') + prefix + match[2]
    } else if (active >= 0) rows[active].value += '\n' + line
    else if (line.trim()) rest.push(line)
  }
  return { rows, rest: rest.join('\n') }
}
