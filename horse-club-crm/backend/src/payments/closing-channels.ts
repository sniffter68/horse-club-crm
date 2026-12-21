import { Prisma } from '@prisma/client';

function object(value: Prisma.JsonValue | undefined): Prisma.JsonObject | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined;
}

function amount(value: Prisma.JsonValue | undefined) {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  return /^-?\d+(\.\d{1,2})?$/.test(text) ? new Prisma.Decimal(text).toFixed(2) : null;
}

export function closingChannels(snapshot: Prisma.JsonValue) {
  const ledger = object(snapshot);
  const grouped = object(ledger?.cashboxes);
  const rows: Prisma.JsonValue[] = Array.isArray(ledger?.cashboxes) ? ledger.cashboxes : [];
  const groupedRows = ['MAIN', 'BOARDING'].flatMap(cashbox => {
    const group = object(grouped?.[cashbox]);
    return group ? [{ ...group, cashbox }] : [];
  });
  const channels = new Map<string, { cashbox: string; method: string; opening: string | null;
    income: string | null; expense: string | null; internal?: string | null; closing: string | null }>();
  const add = (cashbox: string, method: string, value: Prisma.JsonValue | undefined) => {
    const row = object(value);
    const closing = amount(row?.closing ?? value);
    if (closing === null) return;
    channels.set(`${cashbox}:${method}`, {
      cashbox, method, closing, opening: amount(row?.opening), income: amount(row?.income), expense: amount(row?.expense), ...(row?.internal !== undefined ? { internal: amount(row.internal) } : {}),
    });
  };
  for (const value of [...rows, ...groupedRows, grouped, ledger]) {
    const row = object(value);
    if (!row) continue;
    const cashbox = typeof row.cashbox === 'string' ? row.cashbox : 'CLUB';
    const { method } = row;
    if (typeof method === 'string') {
      const channel = method === 'BANK' || method === 'nonCash' || method === 'NON_CASH' ? 'CARD' : method === 'cash' ? 'CASH' : method;
      if (channel === method || !channels.has(`${cashbox}:${channel}`)) add(cashbox, channel, row);
    } else {
      if (!channels.has(`${cashbox}:CASH`)) add(cashbox, 'CASH', row.cash);
      if (!channels.has(`${cashbox}:CARD`)) add(cashbox, 'CARD', row.nonCash);
    }
  }
  return [...channels.values()];
}
