// How long a saved door keeps working from what the phone already has. A
// volunteer works a shift with no signal, so the window is an hour from the last
// time the phone reached the server: every bundle refresh and every sync moves
// it forward. Running past it never refuses a scan — a person at the door is not
// sent away because the phone is offline — it only says the copy is older than
// an hour and a refresh is due as soon as there is signal.
export const DOOR_OFFLINE_SESSION_MS = 60 * 60 * 1000;

export function offlineSessionEnd(refreshedAt: string | Date): Date {
  const start =
    typeof refreshedAt === "string" ? new Date(refreshedAt) : refreshedAt;
  return new Date(start.getTime() + DOOR_OFFLINE_SESSION_MS);
}

export function offlineSessionOpen(
  refreshedAt: string | Date,
  now = new Date(),
): boolean {
  const end = offlineSessionEnd(refreshedAt);
  return !Number.isNaN(end.getTime()) && end.getTime() > now.getTime();
}
