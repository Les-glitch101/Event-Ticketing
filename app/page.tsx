export default function HomePage() {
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

      <section className="panel">
        <h2>Where the build is</h2>
        <p>
          The five-table schema is in place at{" "}
          <code>prisma/schema.prisma</code>. The event list, accounts and
          check-in screens follow. See the README for how to run it.
        </p>
      </section>
    </main>
  );
}
