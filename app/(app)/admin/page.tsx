import type { Metadata } from "next";
import Link from "next/link";

import { requireAdmin } from "@/lib/access";
import {
  adminCancelEventAction,
  changeRoleAction,
  setActiveAction,
} from "@/lib/actions/admin";
import {
  ADMIN_PAGE_SIZE,
  ROLES,
  countEvents,
  countUsers,
  listAllEvents,
  listUsers,
} from "@/lib/admin";
import { formatWhen } from "@/lib/datetime";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin | Event Ticketing",
};

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  published: "Published",
  cancelled: "Cancelled",
};

const ROLE_LABEL: Record<string, string> = {
  attendee: "Attendee",
  organiser: "Organiser",
  admin: "Admin",
};

type PageProps = {
  searchParams: Promise<{
    problem?: string;
    peoplePage?: string;
    eventsPage?: string;
  }>;
};

function requestedPage(value: string | undefined) {
  return Math.max(0, Number.parseInt(value ?? "1", 10) - 1 || 0);
}

function pageCount(total: number) {
  return Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
}

function adminHref(peoplePage: number, eventsPage: number) {
  return `/admin?peoplePage=${peoplePage + 1}&eventsPage=${eventsPage + 1}`;
}

export default async function AdminPage({ searchParams }: PageProps) {
  const user = await requireAdmin();
  const {
    problem,
    peoplePage: peopleParam,
    eventsPage: eventsParam,
  } = await searchParams;

  const [peopleTotal, eventsTotal] = await Promise.all([
    countUsers(user),
    countEvents(user),
  ]);
  const peoplePages = pageCount(peopleTotal);
  const eventPages = pageCount(eventsTotal);
  // A page number past the end falls back to the last page rather than an
  // empty table, so a stale link still shows something.
  const peoplePage = Math.min(requestedPage(peopleParam), peoplePages - 1);
  const eventsPage = Math.min(requestedPage(eventsParam), eventPages - 1);

  const [people, events] = await Promise.all([
    listUsers(user, peoplePage),
    listAllEvents(user, eventsPage),
  ]);
  const now = new Date();

  return (
    <main className="page">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Admin</p>
          <h1>Accounts and events</h1>
          <p className="lede">
            An admin oversees: accounts, student approvals and the numbers on
            every event. Organisers run the events themselves. Roles are checked
            in the data layer, so a hidden button is not the rule. Deactivating
            an account leaves its tickets and scans in place but stops it being
            accepted as a signed-in user.
          </p>
        </div>
        <div className="actions">
          <Link className="btn btn-quiet" href="/admin/students">
            Student approvals
          </Link>
        </div>
      </div>

      {problem ? (
        <p className="form-error" role="alert">
          {problem}
        </p>
      ) : null}

      <section className="panel">
        <h2>People</h2>
        <p className="hint">
          An admin cannot change their own role or deactivate themselves, so the
          last admin cannot lock everyone out.
        </p>
        <div className="table-wrap">
          <table className="data data-cards">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Email</th>
                <th scope="col">Role</th>
                <th scope="col">Account</th>
                <th scope="col">Deactivate</th>
              </tr>
            </thead>
            <tbody>
              {people.map((person) => (
                <tr key={person.id}>
                  <th scope="row">
                    {person.name}
                    {person.id === user.id ? (
                      <span className="tag"> you</span>
                    ) : null}
                  </th>
                  <td data-label="Email">{person.email}</td>
                  <td data-label="Role">
                    <form action={changeRoleAction} className="table-form">
                      <input type="hidden" name="userId" value={person.id} />
                      <select
                        name="role"
                        defaultValue={person.role}
                        aria-label={`Role for ${person.name}`}
                      >
                        {ROLES.map((role) => (
                          <option key={role} value={role}>
                            {ROLE_LABEL[role]}
                          </option>
                        ))}
                      </select>
                      <button className="btn btn-quiet btn-small" type="submit">
                        Save
                      </button>
                    </form>
                  </td>
                  <td data-label="Status">
                    <span
                      className={`badge badge-${person.isActive ? "published" : "cancelled"}`}
                    >
                      {person.isActive ? "Active" : "Deactivated"}
                    </span>
                  </td>
                  <td>
                    <form action={setActiveAction} className="table-form">
                      <input type="hidden" name="userId" value={person.id} />
                      <input
                        type="hidden"
                        name="active"
                        value={person.isActive ? "false" : "true"}
                      />
                      <button
                        className={
                          person.isActive
                            ? "btn btn-danger btn-small"
                            : "btn btn-quiet btn-small"
                        }
                        type="submit"
                        disabled={person.id === user.id}
                      >
                        {person.isActive ? "Deactivate" : "Reactivate"}
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {peoplePages > 1 ? (
          <nav className="pager" aria-label="Account pages">
            {peoplePage > 0 ? (
              <Link href={adminHref(peoplePage - 1, eventsPage)}>Newer</Link>
            ) : (
              <span />
            )}
            <span>
              Page {peoplePage + 1} of {peoplePages} · {peopleTotal} accounts
            </span>
            {peoplePage + 1 < peoplePages ? (
              <Link href={adminHref(peoplePage + 1, eventsPage)}>Older</Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>

      <section className="panel">
        <h2>Every event</h2>
        <p className="hint">
          Any event, whichever organiser owns it. The title opens its dashboard,
          which is read only here: editing and publishing stay with the
          organiser. Cancelling stops sales and check-in and marks the valid
          tickets cancelled; used tickets keep their check-in record.
        </p>
        <div className="table-wrap">
          <table className="data data-cards">
            <thead>
              <tr>
                <th scope="col">Event</th>
                <th scope="col">Organiser</th>
                <th scope="col">When</th>
                <th scope="col">Sold</th>
                <th scope="col">Status</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {events.map((event) => {
                // Counted by the query; the tickets themselves are not loaded.
                const sold = event._count.tickets;

                return (
                  <tr key={event.id}>
                    <th scope="row">
                      <Link
                        href={`/organiser/events/${event.id}/dashboard`}
                      >
                        {event.title}
                      </Link>
                    </th>
                    <td data-label="Organiser">{event.organiser.name}</td>
                    <td data-label="When">{formatWhen(event.startsAt)}</td>
                    <td data-label="Sold">
                      {sold} of {event.capacity}
                    </td>
                    <td data-label="Status">
                      <span className={`badge badge-${event.status}`}>
                        {STATUS_LABEL[event.status] ?? event.status}
                      </span>
                      {event.endsAt < now ? (
                        <span className="tag">Past</span>
                      ) : null}
                    </td>
                    <td>
                      {event.status === "cancelled" ? (
                        <span className="hint">Already cancelled</span>
                      ) : (
                        <form action={adminCancelEventAction}>
                          <input type="hidden" name="eventId" value={event.id} />
                          <button
                            className="btn btn-danger btn-small"
                            type="submit"
                          >
                            Cancel event
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {eventPages > 1 ? (
          <nav className="pager" aria-label="Event pages">
            {eventsPage > 0 ? (
              <Link href={adminHref(peoplePage, eventsPage - 1)}>Newer</Link>
            ) : (
              <span />
            )}
            <span>
              Page {eventsPage + 1} of {eventPages} · {eventsTotal} events
            </span>
            {eventsPage + 1 < eventPages ? (
              <Link href={adminHref(peoplePage, eventsPage + 1)}>Older</Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>
    </main>
  );
}
