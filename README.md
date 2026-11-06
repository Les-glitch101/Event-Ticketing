# Event Ticketing with QR Check-in

Project 7, completed individually by Lesiamo Mokone (20240514) for the Software
Engineer work experience module.

A student society sells tickets over WhatsApp and keeps the buyer list in a
spreadsheet. On the night, two volunteers scroll that spreadsheet on a phone to
find a name, and a screenshot of someone else's ticket looks exactly like the
real one. This project gives every ticket one record, one code and one accepted
scan.

## Current state

End of week 1. The database schema, the seed data, the app skeleton and
accounts are in place: registration, sign-in and sign-out work against the
seeded users. Booking, the QR ticket page, check-in and the organiser dashboard
follow in weeks 2 to 4, in the order laid out in the project plan.

## Stack

| Part     | Choice                       | Why                                                          |
| -------- | ---------------------------- | ------------------------------------------------------------ |
| Language | TypeScript                   | One language across server and browser, and typed query results |
| Framework | Next.js 16, App Router      | Server components keep database access on the server, and it runs on a phone as a web page |
| Database | SQLite through Prisma 6      | No separate server to install, so a marker can run it in one step |
| Passwords | bcryptjs, cost 12           | Hashed passwords, as the brief requires                      |

Prisma is pinned to 6.19.3. The 8.x line was still a release candidate when this
was set up, and a course project should not be built on a release candidate.

## Running it

Requires Node.js 20.9 or newer. Written against Node 24.

```bash
npm install
npm run db:deploy     # creates prisma/dev.db from the committed migration
npm run db:seed       # loads the sample data
npm run dev           # http://localhost:3000
```

`npm run db:reset -- --force` wipes the database, re-applies the migration and
re-seeds it in one go, which is the fastest way back to a known state.

`.env` is committed on purpose so there is nothing to create before the first
run. It holds the local SQLite path and a clearly labelled development session
secret. Deploying anywhere real means replacing `SESSION_SECRET` with your own
32+ character random string; the code refuses to start in production without
one.

## Test logins

All seeded accounts use the password `Password123!`.

| Email                  | Role      | Name           |
| ---------------------- | --------- | -------------- |
| admin@example.com      | admin     | Naledi Khumalo |
| organiser@example.com  | organiser | Sipho Dlamini  |
| organiser2@example.com | organiser | Anele Mokoena  |
| attendee@example.com   | attendee  | Thandi Mokoena |
| attendee2@example.com  | attendee  | Karabo Nkosi   |

Sign-in works at `/signin`. Sessions are a signed, http-only cookie that lasts
seven days, and the account is re-read from the database on every request, so
deleting a user ends their session at once rather than when the cookie expires.
Passwords are checked with bcrypt at cost 12.

Registration at `/register` always creates an attendee. The role is set on the
server and never read from the form, so nobody can post `role=admin` and promote
themselves. Organiser and admin accounts exist only through the seed script.

### What the server checks

Every rule below runs in the server action, not in the browser, so turning off
JavaScript or editing the DOM changes nothing:

| Field    | Rule                                                        |
| -------- | ----------------------------------------------------------- |
| Name     | 2 to 80 characters after trimming                           |
| Email    | Valid shape, lowercased, unique across accounts             |
| Password | 10 to 72 characters, at least one letter and one number     |
| Sign-in  | One message for a wrong email and a wrong password alike    |

The last row is BR-14 in the plan: a failed sign-in never says which field was
wrong, so the form cannot be used to discover which addresses have accounts.

There are two organisers on purpose. Rule BR-12 says an organiser only reaches
their own events, and that is hard to demonstrate with one of them.

## Database

Five tables: `users`, `events`, `ticket_types`, `tickets` and `check_ins`. The
entity relationship diagram and the reasoning behind each constraint are in the
project plan (`docs/02-project-plan.md`, section "Database design").

Two things worth knowing before reading the schema:

- Money is stored as whole cents in an integer, never as a float.
- SQLite has no enum type, so `role`, `status` and `check_ins.result` are text
  columns whose allowed values are enforced in application code.

Seeded values:

| Column             | Allowed values                                                     |
| ------------------ | ------------------------------------------------------------------ |
| `users.role`       | `attendee`, `organiser`, `admin`                                   |
| `events.status`    | `draft`, `published`, `cancelled`                                  |
| `tickets.status`   | `valid`, `cancelled`, `used`                                       |
| `check_ins.result` | `accepted`, `already_used`, `cancelled`, `unknown`, `wrong_event`, `outside_window` |

## Libraries

Every library is listed here with its licence, as rules 4 and 5 require. None of
them performs the project's own work: the capacity rule, the cancellation
window and the single-use check-in are written in this repository.

| Library        | Used for                             | Licence    |
| -------------- | ------------------------------------ | ---------- |
| next           | Pages, routing, server components    | MIT        |
| react          | Interface                            | MIT        |
| prisma, @prisma/client | Schema, migrations, queries  | Apache-2.0 |
| bcryptjs       | Password hashing                     | MIT        |
| typescript     | Types                                | Apache-2.0 |
| tsx            | Running the seed script              | MIT        |

## AI and copied code

Rule 4 requires this section. The project plan, the wireframes, the ERD and the
scaffolding in this repository were produced with the help of an AI assistant,
then reviewed and corrected by me. The seed data and the schema were checked
against the plan before the first commit. I can explain every part of it in the
presentation, and anything added later from an example or a tutorial will be
recorded here with its source.

## Repository access

The repository is private. The facilitator and the GSS review team need to be
added as a collaborator, or the repository has to be made public before the
final submission, otherwise the link in the selection form returns a 404.

## Documents

| File                                             | What it is                        |
| ------------------------------------------------ | --------------------------------- |
| `docs/Mokone_20240514_Project7_SelectionForm.docx` | Deliverable 1, project selection  |
| `docs/Mokone_20240514_Project7_ProjectPlan.docx`   | Deliverable 2, project plan       |
| `docs/02-project-plan.md`                        | Source the plan is generated from |
| `docs/img/`                                      | ERD and wireframes                |
| `scripts/`                                       | Generators for the diagrams and the Word files |
