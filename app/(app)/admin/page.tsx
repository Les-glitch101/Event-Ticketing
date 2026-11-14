import type { Metadata } from "next";
import Link from "next/link";

import { requireAdmin } from "@/lib/access";
import {
  adminCancelEventAction,
  changeRoleAction,
  setActiveAction,
} from "@/lib/actions/admin";
import { ROLES, listAllEvents, listUsers } from "@/lib/admin";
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
  searchParams: Promise<{ problem?: string }>;
};

export default async function AdminPage({ searchParams }: PageProps) {
  const user = await requireAdmin();
  const { problem } = await searchParams;

  const [people, events] = await Promise.all([
    listUsers(user),
    listAllEvents(user),
  ]);
  const now = new Date();

  return (
    <main className="page">
      <div className="panel-head">
        <div>
          <p className="eyebrow">Admin</p>
          <h1>Accounts and events</h1>
          <p className="lede">
            Roles are checked in the data layer, so a hidden button is not the
            rule. Deactivating an account leaves its tickets and scans in place
            but stops it being accepted as a signed-in user.
          </p>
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
          <table className="data">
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
                  <td>{person.email}</td>
                  <td>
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
                  <td>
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
      </section>

      <section className="panel">
        <h2>Every event</h2>
        <p className="hint">
          Any event, whichever organiser owns it. Cancelling stops sales and
          check-in and marks the valid tickets cancelled; used tickets keep
          their check-in record.
        </p>
        <div className="table-wrap">
          <table className="data">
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
                const sold = event.tickets.filter(
                  (ticket) =>
                    ticket.status === "valid" || ticket.status === "used",
                ).length;

                return (
                  <tr key={event.id}>
                    <th scope="row">
                      <Link href={`/organiser/events/${event.id}`}>
                        {event.title}
                      </Link>
                    </th>
                    <td>{event.organiser.name}</td>
                    <td>{formatWhen(event.startsAt)}</td>
                    <td>
                      {sold} of {event.capacity}
                    </td>
                    <td>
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
      </section>
    </main>
  );
}
