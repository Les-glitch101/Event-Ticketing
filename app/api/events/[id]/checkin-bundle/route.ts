import { NextResponse } from "next/server";

import { buildBundlePayload, signBundle } from "@/lib/checkin-bundle";
import { findOwnedEvent } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// The door downloads this once while it has a connection and keeps the signed
// copy on the phone. A route handler rather than a server action, so the bundle
// is plain JSON the browser can verify and store.
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }
  // An admin oversees the event; the door belongs to its organiser.
  if (user.role !== "organiser") {
    return NextResponse.json(
      { error: "Only the event's organiser can open this door." },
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
      { error: "Publish the event before taking a door bundle." },
      { status: 409 },
    );
  }

  const tickets = await prisma.ticket.findMany({
    where: { eventId: event.id, status: { in: ["valid", "used"] } },
    orderBy: { code: "asc" },
    select: {
      code: true,
      status: true,
      checkedInAt: true,
      checkedInBy: { select: { name: true } },
      attendee: { select: { name: true } },
      ticketType: { select: { name: true } },
    },
  });

  const payload = buildBundlePayload({
    id: event.id,
    title: event.title,
    startsAt: event.startsAt,
    endsAt: event.endsAt,
    scannedById: user.id,
    scannedByName: user.name,
    tickets: tickets.map((ticket) => ({
      code: ticket.code,
      status: ticket.status,
      checkedInAt: ticket.checkedInAt,
      checkedInByName: ticket.checkedInBy?.name ?? null,
      attendeeName: ticket.attendee.name,
      typeName: ticket.ticketType.name,
    })),
  });

  const envelope = await signBundle(payload);
  return NextResponse.json(envelope, {
    headers: { "cache-control": "no-store" },
  });
}
