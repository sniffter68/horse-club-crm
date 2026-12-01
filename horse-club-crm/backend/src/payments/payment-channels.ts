import { BadRequestException } from '@nestjs/common';
import { Prisma, type PaymentMethod } from '@prisma/client';

export const cashChannels = ['CASH', 'CARD', 'BANK_ACCOUNT'] as const;
export type CashChannel = typeof cashChannels[number];
export const acceptedPaymentMethods = ['CASH', 'CARD', 'TERMINAL', 'BANK_ACCOUNT'] as const;

export const paymentSettingsDefaults = {
  enableCash: true,
  enableCardTransfer: true,
  enableTerminal: false,
  terminalAcquiringPercent: 0,
  enableBankAccount: false,
};

export const paymentSettingsSelect = {
  enableCash: true,
  enableCardTransfer: true,
  enableTerminal: true,
  terminalAcquiringPercent: true,
  enableBankAccount: true,
} satisfies Prisma.ClubPaymentSettingsSelect;

const settingForMethod = {
  CASH: 'enableCash',
  CARD: 'enableCardTransfer',
  TERMINAL: 'enableTerminal',
  BANK_ACCOUNT: 'enableBankAccount',
} as const;

export function paymentChannel(method: string): CashChannel | 'UNSPECIFIED' {
  if (method === 'CASH' || method === 'UNSPECIFIED') return method;
  return method === 'TERMINAL' || method === 'BANK_ACCOUNT' ? 'BANK_ACCOUNT' : 'CARD';
}

export function paymentChannelSql(method: Prisma.Sql) {
  return Prisma.sql`CASE WHEN ${method} IN ('CASH', 'UNSPECIFIED') THEN ${method}
    WHEN ${method} IN ('TERMINAL', 'BANK_ACCOUNT') THEN 'BANK_ACCOUNT' ELSE 'CARD' END`;
}

export async function readPaymentSettings(tx: Pick<Prisma.TransactionClient, 'clubPaymentSettings'>) {
  return await tx.clubPaymentSettings.findUnique({ where: { id: 1 }, select: paymentSettingsSelect }) ?? paymentSettingsDefaults;
}

export function acquiringAmounts(value: Prisma.Decimal.Value, percent: Prisma.Decimal.Value) {
  const amount = new Prisma.Decimal(value);
  const acquiringFee = amount.mul(percent).div(100).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return { acquiringFee, netAmount: amount.minus(acquiringFee) };
}

export async function receiptAmounts(tx: Prisma.TransactionClient, method: PaymentMethod, amount: Prisma.Decimal.Value) {
  const settings = await readPaymentSettings(tx);
  if (method === 'UNSPECIFIED' || method === 'CARD_TERMINAL' || method === 'SBP' || method === 'TRANSFER'
    || !settings[settingForMethod[method]]) {
    throw new BadRequestException('Способ оплаты отключён в настройках клуба');
  }
  const acquiringPercent = method === 'TERMINAL' ? new Prisma.Decimal(settings.terminalAcquiringPercent) : null;
  return { ...acquiringAmounts(amount, acquiringPercent ?? 0), acquiringPercent };
}
