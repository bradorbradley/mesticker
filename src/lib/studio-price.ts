/**
 * Mail-order sheet pricing (client-safe): $10 for one sheet, $18 for two, $27 for three,
 * $9 a sheet after that. Shipping in the US is included.
 */
export const MAX_SHEETS = 10;
export function perSheet(n: number): number {
  return n >= 2 ? 900 : 1000;
}
export const sheetTotal = (n: number) => n * perSheet(n);
export const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
