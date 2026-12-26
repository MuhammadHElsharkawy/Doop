export const maxQuantity = 999_999_999_999;

export const quantity = (value: unknown): value is number =>
  typeof value === 'number' &&
  Number.isSafeInteger(value) &&
  value >= 0 &&
  !Object.is(value, -0) &&
  value <= maxQuantity;

const metricUnits = new Map<string, readonly [string, bigint]>([
  ['ml', ['volume', 1n]],
  ['mL', ['volume', 1n]],
  ['milliliters', ['volume', 1n]],
  ['millilitres', ['volume', 1n]],
  ['L', ['volume', 1000n]],
  ['l', ['volume', 1000n]],
  ['liters', ['volume', 1000n]],
  ['litres', ['volume', 1000n]],
  ['mm', ['length', 1n]],
  ['cm', ['length', 10n]],
  ['m', ['length', 1000n]],
  ['km', ['length', 1000000n]],
  ['mg', ['mass', 1n]],
  ['g', ['mass', 1000n]],
  ['kg', ['mass', 1000000n]],
]);

export function convertHabitQuantity(total: number, from: string, to: string) {
  if (from === to) return total;
  const source = metricUnits.get(from);
  const destination = metricUnits.get(to);
  if (!source || !destination || source[0] !== destination[0]) return;
  const scaled = BigInt(total) * source[1];
  if (scaled % destination[1] !== 0n) return;
  const result = Number(scaled / destination[1]);
  return quantity(result) ? result : undefined;
}
