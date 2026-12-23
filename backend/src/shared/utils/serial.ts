import { localToday } from './date';
/**
 * Generates a prefixed reference number like CS-20261210-482910.
 */
export function generateSerial(prefix: string): string {
  const datePart = localToday().replace(/-/g, '');
  const randomPart = Math.floor(100000 + Math.random() * 900000);
  return `${prefix}-${datePart}-${randomPart}`;
}
