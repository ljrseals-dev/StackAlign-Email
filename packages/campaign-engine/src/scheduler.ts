/**
 * Resolve the next occurrence of 09:00 in a recipient's IANA timezone.
 * Intl is used to resolve daylight-saving offsets; the returned value is UTC epoch ms.
 */
export function nextRecipientLocalNineAm(now: number, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  });
  const parts = formatter.formatToParts(new Date(now));
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const year = Number(values.year);
  const month = Number(values.month);
  const day = Number(values.day);
  const hour = Number(values.hour);
  const localDate = new Date(Date.UTC(year, month - 1, day));
  if (hour >= 9) localDate.setUTCDate(localDate.getUTCDate() + 1);
  const target = Date.UTC(localDate.getUTCFullYear(), localDate.getUTCMonth(), localDate.getUTCDate(), 9, 0, 0, 0);
  let candidate = target;
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const observed = formatter.formatToParts(new Date(candidate));
    const p = Object.fromEntries(observed.map((part) => [part.type, part.value]));
    const observedAsUtc = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
    const delta = target - observedAsUtc;
    if (delta === 0) break;
    candidate += delta;
  }
  return candidate;
}

export function validateSchedule(sendAt: number, now = Date.now()): void {
  if (!Number.isFinite(sendAt) || sendAt <= now) throw new RangeError("Campaign sendAt must be a future timestamp.");
}
