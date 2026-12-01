import { NextResponse } from "next/server";

import { MAX_SYNC_BATCH, applyQueuedScans } from "@/lib/door-queue";
import type { QueuedScanUpload } from "@/lib/door-types";
import { findOwnedEvent } from "@/lib/events";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// The offline door sends its queue here when the phone has a connection again.
// A route handler rather than a server action, so the phone can retry the same
// batch after a dropped connection without a page round trip.
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  // An admin oversees the event; the door belongs to its organiser.
  if (user.role !== "organiser") {
    return NextResponse.json(
      { error: "Only the event's organiser can sync this door." },
      { status: 403 },
    );
  }

  const { id } = await context.params;
  const event = await findOwnedEvent(user, id);
  if (!event) {
    return NextResponse.json(
      { error: "That event does not exist." },
      { status: 404 },
    );
  }
  if (event.status !== "published") {
    return NextResponse.json(
      { error: "This event is not taking check-ins." },
      { status: 409 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Send the scans as JSON." },
      { status: 400 },
    );
  }

  const scans = (body as { scans?: unknown } | null)?.scans;
  if (!Array.isArray(scans)) {
    return NextResponse.json(
      { error: "Send the scans as a list." },
      { status: 400 },
    );
  }
  if (scans.length > MAX_SYNC_BATCH) {
    return NextResponse.json(
      { error: `Send at most ${MAX_SYNC_BATCH} scans at a time.` },
      { status: 400 },
    );
  }

  // No interactive scan limit here: an evening's queue arrives in one batch, and
  // the size cap above is what bounds it.
  const result = await applyQueuedScans(
    user,
    event,
    scans as QueuedScanUpload[],
  );

  return NextResponse.json(result, {
    headers: { "cache-control": "no-store" },
  });
}
