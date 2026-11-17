// A small fixed-window limiter for actions that are otherwise cheap to repeat.
// The app runs as one Next.js process over SQLite, so memory is enough here; a
// multi-instance deployment would need a shared store instead.
type Bucket = {
  count: number;
  resetAt: number;
};

type RateLimitResult =
  | { allowed: true; remaining: number }
  | { allowed: false; retryAfterSeconds: number };

const buckets = new Map<string, Bucket>();
const PRUNE_AT = 10_000;

function prune(now: number) {
  if (buckets.size < PRUNE_AT) {
    return;
  }
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}

// Call this once for each attempt, including attempts that will be refused by
// another rule. Counting refusals is what stops an account probing in a loop.
export function takeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): RateLimitResult {
  prune(now);

  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: limit - 1 };
  }

  if (current.count >= limit) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }

  current.count += 1;
  return { allowed: true, remaining: limit - current.count };
}

// Exposed for tests so one case cannot inherit another case's window.
export function resetRateLimits() {
  buckets.clear();
}
