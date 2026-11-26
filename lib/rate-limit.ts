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

// Starts a window without spending anything, for a cooldown that should begin
// the moment an email goes out rather than the first time someone asks again.
export function noteRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
) {
  prune(now);
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
  }
}

// How long the key has left, without changing it. Zero means the action would be
// allowed now.
export function rateLimitWaitSeconds(
  key: string,
  limit: number,
  now = Date.now(),
) {
  const current = buckets.get(key);
  if (!current || current.resetAt <= now || current.count < limit) {
    return 0;
  }
  return Math.max(1, Math.ceil((current.resetAt - now) / 1000));
}

// A reservation can be handed back when the guarded action succeeds. Sign-in
// reserves before the password check, then refunds the reservation on a correct
// password, so successful logins do not consume the failure budget while a
// burst of concurrent guesses is still capped.
export function releaseRateLimit(key: string) {
  const current = buckets.get(key);
  if (!current) {
    return;
  }
  current.count = Math.max(0, current.count - 1);
  if (current.count === 0) {
    buckets.delete(key);
  }
}

// Exposed for tests so one case cannot inherit another case's window.
export function resetRateLimits() {
  buckets.clear();
}
