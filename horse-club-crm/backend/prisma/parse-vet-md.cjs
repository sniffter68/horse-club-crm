const dopingStatuses = new Map([
  ['запрещённое', 'PROHIBITED'], ['запрещенное', 'PROHIBITED'],
  ['контролируемое', 'CONTROLLED'], ['не регулируется', 'UNREGULATED'],
]);

function parseCatalog(markdown, kind) {
  const entries = new Map();
  let category;
  let columns;
  for (const [index, raw] of markdown.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (line.startsWith('## ')) {
      category = line.slice(3).replace(/^\d+\.\s+/, '').trim();
      columns = undefined;
      continue;
    }
    if (!category || !line.startsWith('|') || !line.endsWith('|')) continue;
    const cells = line.slice(1, -1).split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
    if (/^(Код|Действующее вещество|Группа|Препарат(?:\/метод)?)$/.test(cells[0])) {
      columns = cells;
      continue;
    }
    if (!columns || cells.every(cell => /^:?-{3,}:?$/.test(cell))) continue;
    if (cells.length !== columns.length || !cells[0] || kind === 'procedure' && !cells[1]) {
      throw new Error(`Некорректная строка справочника: ${category}, строка ${index + 1}`);
    }
    const field = (...names) => cells[columns.findIndex(column => names.includes(column))] || null;
    const entry = kind === 'procedure'
      ? { code: cells[0], category, name: cells[1], note: cells[2] || null, requiresVet: true }
      : { name: cells[0], category, tradeNames: field('Примеры'),
        usage: [field('Действующие вещества'), field('Применение', 'Спектр')].filter(Boolean).join(' — ') || null,
        dopingStatus: dopingStatuses.get(field('Допинг')?.toLowerCase()) ?? 'CHECK', rxOnly: true };
    const key = kind === 'procedure' ? entry.code : JSON.stringify([category, entry.name]);
    if (entries.has(key)) throw new Error(`Повтор ключа справочника: ${key}`);
    entries.set(key, entry);
  }
  if (!entries.size) throw new Error(`Справочник пуст: ${kind}`);
  return [...entries.values()];
}

module.exports = { parseCatalog };
