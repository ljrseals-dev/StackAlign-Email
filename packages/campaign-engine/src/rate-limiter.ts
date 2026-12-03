export interface RateLimitReservation {
  allowed: boolean;
  retryAt: number | null;
  remaining: number;
}

/** Fixed-window hourly limiter; caller persists reservations for multi-process deployments. */
export class HourlyRateLimiter {
  private readonly reservations = new Map<string, number[]>();

  reserve(key: string, cap: number, now = Date.now()): RateLimitReservation {
    if (!Number.isInteger(cap) || cap < 1) throw new RangeError("Hourly cap must be a positive integer.");
    const windowStart = now - 60 * 60 * 1000;
    const active = (this.reservations.get(key) ?? []).filter((timestamp) => timestamp > windowStart);
    if (active.length >= cap) {
      this.reservations.set(key, active);
      return { allowed: false, retryAt: active[0]! + 60 * 60 * 1000, remaining: 0 };
    }
    active.push(now);
    this.reservations.set(key, active);
    return { allowed: true, retryAt: null, remaining: cap - active.length };
  }
}
