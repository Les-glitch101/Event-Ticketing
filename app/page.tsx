import { prisma } from "@/lib/prisma";

// The list changes whenever someone books, so it is rendered per request
// rather than baked at build time.
export const dynamic = "force-dynamic";

function formatRand(cents: number) {
  return `R${(cents / 100).toFixed(0)}`;
}

function formatWhen(date: Date) {
  return new Intl.DateTimeFormat("en-ZA", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Johannesburg",
  }).format(date);
}

export default async function HomePage() {
  const events = await prisma.event.findMany({
    where: { status: "published" },
    orderBy: { startsAt: "asc" },
    include: { ticketTypes: { orderBy: { priceCents: "asc" } } },
  });

  // Cancelled tickets return their seat, so only valid and used ones count
  // against capacity.
  const taken = await prisma.ticket.groupBy({
    by: ["eventId"],
    where: { status: { in: ["valid", "used"] } },
    _count: { _all: true },
  });
  const takenByEvent = new Map(
    taken.map((row) => [row.eventId, row._count._all]),
  );

  return (
    <main className="page">
      <header className="hero">
        <p className="eyebrow">Event Ticketing with QR Check-in</p>
        <h1>One ticket, one door, one scan</h1>
        <p className="lede">
          Organisers publish an event with a fixed number of seats. Attendees
          reserve a ticket and get a code that becomes a QR image. At the door,
          staff scan the code once and the ticket is used for good.
        </p>
      </header>

      {events.length === 0 ? (
        <section className="panel">
          <h2>No published events yet</h2>
          <p>
            Seed the database with <code>npm run db:seed</code> to load the
            sample events.
          </p>
        </section>
      ) : (
        <ul className="event-list">
          {events.map((event) => {
            const remaining = event.capacity - (takenByEvent.get(event.id) ?? 0);
            const cheapest = event.ticketTypes[0];

            return (
              <li className="event-card" key={event.id}>
                <h3>{event.title}</h3>
                <p className="event-meta">
                  {formatWhen(event.startsAt)} &middot; {event.venue}
                </p>
                <p className="event-meta">
                  {event.ticketTypes.map((type) => (
                    <span className="tag" key={type.id}>
                      {type.name} {formatRand(type.priceCents)}
                    </span>
                  ))}
                </p>
                <p className={remaining > 0 ? "seats" : "seats seats-none"}>
                  {remaining > 0
                    ? `${remaining} of ${event.capacity} seats left`
                    : "Sold out"}
                  {cheapest ? `, from ${formatRand(cheapest.priceCents)}` : ""}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
