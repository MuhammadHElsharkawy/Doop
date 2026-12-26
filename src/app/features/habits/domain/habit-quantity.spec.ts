import { expect, it } from 'vitest';
import { parseHabitQuantity } from '../../../core/workspace-v6/habit-activity';
import { convertHabitQuantity } from '../../../core/workspace-v6/quantity';

it('converts only supported amounts representable exactly at storage precision', () => {
  expect(convertHabitQuantity(1234, 'L', 'mL')).toBe(1234000);
  expect(convertHabitQuantity(1234000, 'mL', 'liters')).toBe(1234);
  expect(convertHabitQuantity(1, 'mL', 'L')).toBeUndefined();
  expect(convertHabitQuantity(1000, 'cups', 'L')).toBeUndefined();
  expect(convertHabitQuantity(1000, 'g', 'L')).toBeUndefined();
  expect(convertHabitQuantity(999999999999, 'L', 'mL')).toBeUndefined();
});

it('maps English and Arabic quantities to exact thousandths within the portable bound', () => {
  expect(parseHabitQuantity('٢٫٣٧٥')).toBe(2375);
  expect(parseHabitQuantity('۰٫۰۰۱')).toBe(1);
  expect(parseHabitQuantity('999999999.999')).toBe(999999999999);
  expect(parseHabitQuantity('1000000000')).toBeUndefined();
  expect(parseHabitQuantity('0.0001')).toBeUndefined();
  expect(parseHabitQuantity('2,000')).toBeUndefined();
  expect(parseHabitQuantity('1e-3')).toBeUndefined();
});
