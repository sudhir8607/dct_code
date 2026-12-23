/** Today's date as YYYY-MM-DD in the server's local time (India). Date.toISOString() is UTC and is a day behind before 05:30 IST. */
export function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
