// Times are stored in UTC. South Africa is UTC+2 all year round with no
// daylight saving, so converting the value an organiser types is a fixed
// offset rather than a time zone lookup.

const SAST_OFFSET = "+02:00";
const SAST_OFFSET_MS = 2 * 60 * 60 * 1000;

export function formatRand(cents: number) {
  return `R${(cents / 100).toFixed(2).replace(/\.00$/, "")}`;
}

export function formatWhen(date: Date) {
  return new Intl.DateTimeFormat("en-ZA", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

// A date-only form used for records such as an approval. It stays on
// Johannesburg time rather than whatever time zone the server happens to use.
export function formatDate(date: Date) {
  return new Intl.DateTimeFormat("en-ZA", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

// "2026-11-21T19:00" typed into a datetime-local field means seven in the
// evening in Johannesburg, whatever time zone the server happens to be in.
export function parseSastDateTime(value: string): Date | null {
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return null;
  }
  const date = new Date(`${trimmed}:00${SAST_OFFSET}`);
  return Number.isNaN(date.getTime()) ? null : date;
}

// The Johannesburg calendar day a moment falls in, as a half-open UTC range.
// "Same day" means the day the organiser typed, not whatever day the server's
// own time zone would put a late-evening event on.
export function sastDayWindow(date: Date) {
  const shifted = new Date(date.getTime() + SAST_OFFSET_MS);
  const midnightUtc =
    Date.UTC(
      shifted.getUTCFullYear(),
      shifted.getUTCMonth(),
      shifted.getUTCDate(),
    ) - SAST_OFFSET_MS;

  return {
    start: new Date(midnightUtc),
    end: new Date(midnightUtc + 24 * 60 * 60 * 1000),
  };
}

// BR-05: a ticket can be cancelled until 48 hours before the start. The cutoff
// is a fixed offset rather than a calendar rule, so it needs no special cases.
export const CANCELLATION_WINDOW_HOURS = 48;

export function cancellationClosesAt(startsAt: Date) {
  return new Date(startsAt.getTime() - CANCELLATION_WINDOW_HOURS * 60 * 60 * 1000);
}

// The wording US-11 asks for, for example "19:00 on 19 November". Built from two
// formatters so the date part reads naturally rather than as a timestamp.
export function formatClosingTime(date: Date) {
  const time = new Intl.DateTimeFormat("en-ZA", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Africa/Johannesburg",
  }).format(date);
  const day = new Intl.DateTimeFormat("en-ZA", {
    day: "numeric",
    month: "long",
    timeZone: "Africa/Johannesburg",
  }).format(date);

  return `${time} on ${day}`;
}

// The inverse, for filling a datetime-local field from a stored date.
export function toLocalInputValue(date: Date) {
  return new Date(date.getTime() + SAST_OFFSET_MS).toISOString().slice(0, 16);
}
