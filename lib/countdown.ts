// How long until the door opens, as words rather than a raw duration. Kept out
// of the component so the wording can be checked on its own.
export function formatTimeUntil(target: number, now = Date.now()) {
  const minutes = Math.ceil((target - now) / 60_000);
  if (minutes <= 0) {
    return "less than a minute";
  }

  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;

  const parts: string[] = [];
  if (days) {
    parts.push(`${days} ${days === 1 ? "day" : "days"}`);
  }
  if (hours) {
    parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  }
  // Minutes only matter on the last day: "2 days 5 hours 12 minutes" is noise
  // when the staff member is coming back tomorrow.
  if (!days && mins) {
    parts.push(`${mins} ${mins === 1 ? "minute" : "minutes"}`);
  }

  return parts.join(" ") || "less than a minute";
}

// The ticket email cooldown is spoken in minutes, rounded up so a disabled
// button never reads "0 minutes".
export function formatMinutesLeft(seconds: number) {
  const minutes = Math.ceil(seconds / 60);
  if (minutes <= 0) {
    return "less than a minute";
  }
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}
