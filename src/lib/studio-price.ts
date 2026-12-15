/**
 * Mail-order sheet pricing (client-safe): $10 a sheet, cheaper per sheet as the order grows.
 * Shipping in the US is included.
 */
export const MAX_SHEETS = 10;
export function perSheet(n: number): number {
  return n >= 10 ? 600 : n >= 5 ? 700 : n >= 3 ? 800 : n === 2 ? 900 : 1000;
}
export const sheetTotal = (n: number) => n * perSheet(n);
export const dollars = (cents: number) => `$${(cents / 100).toFixed(cents % 100 ? 2 : 0)}`;
