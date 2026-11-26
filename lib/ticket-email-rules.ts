import {
  noteRateLimit,
  rateLimitWaitSeconds,
  releaseRateLimit,
  takeRateLimit,
} from "@/lib/rate-limit";

// Fifteen minutes between emails for the same ticket. It is long enough that the
// button cannot be used as a mail relay and short enough that someone whose
// ticket never arrived can still get it before the event.
export const TICKET_EMAIL_COOLDOWN_MINUTES = 15;
export const TICKET_EMAIL_COOLDOWN_SECONDS = TICKET_EMAIL_COOLDOWN_MINUTES * 60;

const COOLDOWN_MS = TICKET_EMAIL_COOLDOWN_SECONDS * 1000;

// Keyed by ticket rather than by attendee: two tickets for two different events
// are two separate emails and should not block one another.
function cooldownKey(ticketId: string) {
  return `ticket-email:${ticketId}`;
}

// Called when the purchase email goes out, so the first resend is held too, not
// just the second.
export function noteTicketEmailSent(ticketId: string, now = Date.now()) {
  noteRateLimit(cooldownKey(ticketId), 1, COOLDOWN_MS, now);
}

export function ticketEmailWaitSeconds(ticketId: string, now = Date.now()) {
  return rateLimitWaitSeconds(cooldownKey(ticketId), 1, now);
}

export function takeTicketEmailCooldown(ticketId: string, now = Date.now()) {
  return takeRateLimit(cooldownKey(ticketId), 1, COOLDOWN_MS, now);
}

// A send that failed never reached anyone, so the organiser's next attempt is
// not made to wait for it.
export function releaseTicketEmailCooldown(ticketId: string) {
  releaseRateLimit(cooldownKey(ticketId));
}
