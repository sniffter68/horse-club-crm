import { BadRequestException } from '@nestjs/common';
import { acceptedPaymentMethods, paymentChannelSql, type CashChannel } from './payment-channels';
import { Prisma } from '@prisma/client';
import { DateTime } from 'luxon';
import { cashAdjustments, cashInternalMovements } from './cash-adjustments';

const cashMovements = (archived: boolean) => Prisma.sql`
  SELECT CASE WHEN "boardingContractId" IS NULL THEN 'MAIN' ELSE 'BOARDING' END AS cashbox,
    ${paymentChannelSql(Prisma.sql`method::text`)} AS method, COALESCE("paidAt", "createdAt") AS at, COALESCE("netAmount", amount) AS amount,
    false AS encashment, true AS incoming, false AS prior_period, CASE WHEN "operationType" = 'INCOME' THEN amount ELSE 0 END AS revenue, false AS internal
  FROM "Payment" WHERE status = 'PAID' AND "archivedAt" IS ${archived ? Prisma.sql`NOT NULL` : Prisma.sql`NULL`}
  UNION ALL
  SELECT CASE WHEN p."boardingContractId" IS NOT NULL THEN 'BOARDING' ELSE e."cashboxType" END,
    e."paymentMethod"::text, e.date, -e.amount, e."isEncashment", false, e."isPriorPeriodExpense", 0, false
  FROM "Expense" e LEFT JOIN "Payment" p ON p.id = e."refundPaymentId"
  WHERE e."archivedAt" IS ${archived ? Prisma.sql`NOT NULL` : Prisma.sql`NULL`} AND e."cancelledAt" IS NULL
  ${archived ? Prisma.empty : Prisma.sql`
    UNION ALL SELECT cashbox, method, at, amount, false, amount > 0, false, 0, false
    FROM (${cashAdjustments}) adjustments
    UNION ALL SELECT cashbox, method, at, amount, false, amount > 0, false, 0, true
    FROM (${cashInternalMovements}) internal_movements`}`;

export const cashboxMovements = cashMovements(false);

export async function cashReceiptsByMethod(tx: Prisma.TransactionClient, start: Date, end: Date) {
  const rows = await tx.$queryRaw<Array<{ cashbox: string; method: string; gross: Prisma.Decimal; net: Prisma.Decimal; count: bigint }>>`
    SELECT CASE WHEN "boardingContractId" IS NULL THEN 'MAIN' ELSE 'BOARDING' END AS cashbox,
      CASE WHEN method::text IN ('TERMINAL', 'CARD_TERMINAL') THEN 'TERMINAL'
        WHEN method::text IN ('CARD', 'TRANSFER', 'SBP') THEN 'CARD' ELSE method::text END AS method,
      SUM(amount) AS gross, SUM(COALESCE("netAmount", amount)) AS net, COUNT(*) AS count
    FROM "Payment"
    WHERE status = 'PAID' AND "archivedAt" IS NULL AND "operationType" = 'INCOME'
      AND COALESCE("paidAt", "createdAt") >= ${start} AND COALESCE("paidAt", "createdAt") < ${end}
    GROUP BY 1, 2`;
  return ['MAIN', 'BOARDING'].flatMap(cashbox => [...acceptedPaymentMethods, 'UNSPECIFIED'].flatMap(method => {
    const row = rows.find(item => item.cashbox === cashbox && item.method === method);
    if (!row && method === 'UNSPECIFIED') return [];
    return [{ cashbox, method, gross: row?.gross.toFixed(2) ?? '0.00', net: row?.net.toFixed(2) ?? '0.00',
      fee: row ? row.gross.minus(row.net).toFixed(2) : '0.00', count: Number(row?.count ?? 0) }];
  }));
}

export async function cashboxBalances(tx: Prisma.TransactionClient, asOf: Date) {
  const rows = await tx.$queryRaw<Array<{ cashbox: string; balance: Prisma.Decimal; count: bigint }>>`
    WITH movements AS (${cashboxMovements})
    SELECT cashbox, SUM(amount) AS balance, COUNT(*) AS count FROM movements WHERE at < ${asOf} GROUP BY cashbox`;
  const main = rows.find(row => row.cashbox === 'MAIN'), boarding = rows.find(row => row.cashbox === 'BOARDING');
  return { mainBalance: new Prisma.Decimal(main?.balance ?? 0).toFixed(2), boardingBalance: new Prisma.Decimal(boarding?.balance ?? 0).toFixed(2),
    mainOperationsCount: Number(main?.count ?? 0), boardingOperationsCount: Number(boarding?.count ?? 0) };
}

export async function monthlyCashActivity(tx: Prisma.TransactionClient, asOf: Date) {
  const start = DateTime.fromJSDate(asOf, { zone: 'Europe/Moscow' }).startOf('month').toJSDate();
  const rows = await tx.$queryRaw<Array<{ cashbox: string; method: string; net: Prisma.Decimal | null; count: bigint;
    opening: Prisma.Decimal | null; transfers: Prisma.Decimal | null; priorExpenses: Prisma.Decimal | null;
    income: Prisma.Decimal | null; expense: Prisma.Decimal | null; closing: Prisma.Decimal | null; revenue: Prisma.Decimal | null }>>`
    WITH movements AS (${cashboxMovements})
    SELECT cashbox, method, SUM(amount) FILTER (WHERE at >= ${start} AND NOT encashment AND NOT prior_period AND NOT internal) AS net,
      COUNT(*) FILTER (WHERE at >= ${start} AND NOT encashment AND NOT prior_period AND NOT internal) AS count,
      SUM(amount) FILTER (WHERE at < ${start}) AS opening,
      SUM(amount) FILTER (WHERE at >= ${start} AND incoming AND NOT internal) AS income,
      SUM(revenue) FILTER (WHERE at >= ${start}) AS revenue,
      SUM(-amount) FILTER (WHERE at >= ${start} AND NOT incoming AND NOT internal) AS expense,
      SUM(amount) AS closing,
      SUM(-amount) FILTER (WHERE at >= ${start} AND encashment) AS transfers,
      SUM(-amount) FILTER (WHERE at >= ${start} AND prior_period) AS "priorExpenses"
    FROM movements WHERE at < ${asOf} GROUP BY cashbox, method`;
  const sum = (selected: typeof rows, field: 'opening' | 'net' | 'transfers' | 'priorExpenses' | 'income' | 'expense' | 'closing' | 'revenue') =>
    selected.reduce((total, row) => total.plus(row[field] ?? 0), new Prisma.Decimal(0)).toFixed(2);
  const box = (cashbox: string) => {
    const selected = rows.filter(row => row.cashbox === cashbox);
    return { net: sum(selected, 'net'), opening: sum(selected, 'opening'), income: sum(selected, 'income'),
      expense: sum(selected, 'expense'), closing: sum(selected, 'closing'),
      operationsCount: selected.reduce((count, row) => count + Number(row.count ?? 0), 0) };
  };
  const channel = (method: CashChannel) => {
    const selected = rows.filter(row => row.method === method);
    return { opening: sum(selected, 'opening'), net: sum(selected, 'net'), transfers: sum(selected, 'transfers'), priorExpenses: sum(selected, 'priorExpenses') };
  };
  const balances = ['CASH', 'CARD', 'BANK_ACCOUNT', 'UNSPECIFIED'].map(method => {
    const selected = rows.filter(row => row.method === method);
    return { method, total: sum(selected, 'closing'),
      main: sum(selected.filter(row => row.cashbox === 'MAIN'), 'closing'),
      boarding: sum(selected.filter(row => row.cashbox === 'BOARDING'), 'closing') };
  });
  return { main: box('MAIN'), boarding: box('BOARDING'), cash: channel('CASH'), card: channel('CARD'), bank: channel('BANK_ACCOUNT'),
    balances, revenue: { main: sum(rows.filter(row => row.cashbox === 'MAIN'), 'revenue'), boarding: sum(rows.filter(row => row.cashbox === 'BOARDING'), 'revenue') } };
}

export async function cashboxChannelBalance(tx: Prisma.TransactionClient, cashbox: string, method: CashChannel, asOf: Date) {
  const [row] = await tx.$queryRaw<Array<{ balance: Prisma.Decimal }>>`
    WITH movements AS (${cashboxMovements}) SELECT COALESCE(SUM(amount), 0) AS balance FROM movements
    WHERE cashbox = ${cashbox} AND at <= ${asOf}
      AND method = ${method}`;
  return row?.balance ?? new Prisma.Decimal(0);
}

const salaryAccountNames: Record<CashChannel, string> = { CASH: 'наличные', CARD: 'карта владельца', BANK_ACCOUNT: 'расчётный счёт' };

export async function assertSalaryFunds(tx: Prisma.TransactionClient, method: CashChannel, amount: Prisma.Decimal, date: Date) {
  const balance = await cashboxChannelBalance(tx, 'MAIN', method, date);
  if (balance.lt(amount)) throw new BadRequestException({
    code: 'INSUFFICIENT_PAYROLL_FUNDS',
    message: `Недостаточно средств для выплаты из кассы клуба (${salaryAccountNames[method]}). Учётный остаток: ${balance.toFixed(2)} ₽, к выплате: ${amount.toFixed(2)} ₽. Сверьте остаток или выберите счёт, с которого производится выплата.`,
  });
}

export async function archivedCashboxBalances(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<Array<{ cashbox: string; method: string; balance: Prisma.Decimal; income: Prisma.Decimal; expense: Prisma.Decimal }>>`
    WITH movements AS (${cashMovements(true)})
    SELECT cashbox, method, SUM(amount) AS balance,
      COALESCE(SUM(amount) FILTER (WHERE incoming), 0) AS income,
      COALESCE(SUM(-amount) FILTER (WHERE NOT incoming), 0) AS expense
    FROM movements GROUP BY cashbox, method ORDER BY cashbox, method`;
  return rows.map(({ cashbox, method, balance, income, expense }) => ({
    cashbox, method, balance: balance.toFixed(2), income: income.toFixed(2), expense: expense.toFixed(2),
  }));
}

export async function physicalCashBalances(tx: Prisma.TransactionClient, asOf: Date) {
  const rows = await tx.$queryRaw<Array<{ cashbox: string; balance: Prisma.Decimal }>>`
    WITH movements AS (${cashboxMovements})
    SELECT cashbox, SUM(amount) AS balance FROM movements WHERE method = 'CASH' AND at <= ${asOf} GROUP BY cashbox`;
  const main = new Prisma.Decimal(rows.find(row => row.cashbox === 'MAIN')?.balance ?? 0);
  const boarding = new Prisma.Decimal(rows.find(row => row.cashbox === 'BOARDING')?.balance ?? 0);
  return { main, boarding, total: main.plus(boarding) };
}

export async function assertCashFunds(tx: Prisma.TransactionClient, cashbox: string, amount: Prisma.Decimal.Value, date = new Date()) {
  if ((await cashboxChannelBalance(tx, cashbox, 'CASH', date)).lt(amount))
    throw new BadRequestException('Недостаточно наличных в выбранной кассе');
}
