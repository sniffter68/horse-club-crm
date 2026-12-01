import { IsBoolean, IsNumber, Max, Min } from 'class-validator';

export class UpdatePaymentMethodsDto {
  @IsBoolean() enableCash!: boolean;
  @IsBoolean() enableCardTransfer!: boolean;
  @IsBoolean() enableTerminal!: boolean;
  @IsBoolean() enableBankAccount!: boolean;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) terminalAcquiringPercent!: number;
}
