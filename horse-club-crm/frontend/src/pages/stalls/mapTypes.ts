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
const mealAliases: Record<string, string> = { завтрак: 'утро', обед: 'день', ужин: 'вечер' }

export function feedingRows(notes: string | null) {
  const rows = ['Утро', 'День', 'Вечер', 'Сено, подкормки и особенности'].map(label => ({ label, value: '' }))
  let active = -1
  const rest: string[] = []
  for (const line of (notes ?? '').split('\n')) {
    const match = line.match(/^\s*(Утро|Завтрак|День|Обед|Вечер|Ужин|Сено[^:]*|Подкормки[^:]*):\s*(.*)$/i)
    if (match) {
      const label = match[1].toLowerCase()
      active = rows.findIndex(row => row.label.toLowerCase() === (mealAliases[label] ?? label))
      if (active < 0) active = 3
      rows[active].value += (rows[active].value ? '\n' : '') + (active === 3 ? `${match[1]}: ` : '') + match[2]
    } else if (active >= 0) rows[active].value += '\n' + line
    else if (line.trim()) rest.push(line)
  }
  return { rows, rest: rest.join('\n') }
}
