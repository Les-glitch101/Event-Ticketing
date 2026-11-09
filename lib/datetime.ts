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

// The inverse, for filling a datetime-local field from a stored date.
export function toLocalInputValue(date: Date) {
  return new Date(date.getTime() + SAST_OFFSET_MS).toISOString().slice(0, 16);
}
