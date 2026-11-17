# Event Ticketing with QR Check-in

Project 7, completed individually by Lesiamo Mokone (20240514) for the Software
Engineer work experience module.

A student society sells tickets over WhatsApp and keeps the buyer list in a
spreadsheet. On the night, two volunteers scroll that spreadsheet on a phone to
find a name, and a screenshot of someone else's ticket looks exactly like the
real one. This project gives every ticket one record, one code and one accepted
scan.

## Current state

Week 4 of the build. Every core-scope story is in place: accounts and roles, the
organiser's events and ticket types under the capacity rule, booking with a
simulated payment and a receipt, the ticket page with its QR image,
save-as-PNG and print, attendee cancellation with the 48-hour cut-off and a
simulated refund, phone check-in with a camera scanner and a typed-code
fallback, the per-event dashboard and the admin screens. Discount codes, emailed PDF tickets with a
calendar invite and the simulated gateway are the stretch goals that are also
in. What remains is delivery: the technical report, the manual test table, the
demo video and the live presentation.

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

### Testing on a phone

The dev server listens on all interfaces, so a phone on the same Wi-Fi can open
`http://<computer-ip>:3000` (the address is printed in the terminal). The
computer's LAN addresses are allowed in `next.config.ts`; without that, Next
blocks the browser's script requests from a non-localhost origin and the page
shows but no button on it works.

A camera is only handed to a page in a secure context, and `http://` on a LAN
address is not one. Chrome removes `navigator.mediaDevices` from such a page
before any script runs, so no permission prompt can appear and the scanner is
disabled with a message saying why; this is the browser, not a refused prompt.
The typed code always works, with or without HTTPS.

To make the camera work on a phone, open the app over HTTPS with a certificate
the phone trusts: a tunnel in front of port 3000 (Cloudflare Tunnel, ngrok) or a
deployment. `npm run dev:https` serves HTTPS with a self-signed certificate,
which phone browsers generally still treat as untrusted for camera access even
after the warning is accepted, so do not rely on it for scanning.

A quick tunnel needs no account. Start the dev server with the tunnel's
hostname allowed, because Next blocks dev assets from an origin it does not
know (the same block that leaves a phone page unhydrated):

```bash
npx cloudflared tunnel --url http://localhost:3000
# copy the https://<words>.trycloudflare.com address it prints
DEV_ALLOWED_ORIGINS=<words>.trycloudflare.com npm run dev
```

Open the printed `https://` address on the phone, sign in, and the check-in
page offers the scanner with a real permission prompt. The address is public
while the tunnel runs and changes every time it starts, so stop it when the
testing is done.

`demo.cmd` (or `npm run demo`) does all of that in one step: it starts the
tunnel, reads the hostname it was given, sets `DEV_ALLOWED_ORIGINS` and starts
the dev server. The link is printed in green. Ctrl+C in that window stops both,
and closing the window does the same.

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
The form asks for a cell number and stores it in international form
(`082 123 4567` becomes `+27821234567`), then sends the person to
`/verify-email` for a one-time code (see below). The number is kept as contact
information; identity is confirmed by email.

### What the server checks

Every rule below runs in the server action, not in the browser, so turning off
JavaScript or editing the DOM changes nothing:

| Field    | Rule                                                        |
| -------- | ----------------------------------------------------------- |
| Name     | 2 to 80 characters after trimming                           |
| Email    | Valid shape, lowercased, unique across accounts             |
| Cell     | South African mobile (06, 07 or 08), stored as `+27...`     |
| Password | 10 to 72 characters, at least one letter and one number     |
| Code     | Six digits, 10-minute life, five attempts, resend after 60 s |
| Sign-in  | One message for a wrong email and a wrong password alike    |

The last row is BR-14 in the plan: a failed sign-in never says which field was
wrong, so the form cannot be used to discover which addresses have accounts.

### Verifying your email

Registration ends on `/verify-email`: a six-digit code is emailed to the address
on the account, and the account is marked verified (`User.emailVerifiedAt`) only
when the right code is entered. The code is stored as a bcrypt hash, expires
after ten minutes, allows five wrong attempts, and can be resent after a minute;
a new code replaces the old one, so an older email stops working. Until the
address is confirmed, every app page redirects back to `/verify-email`, and
booking or cancelling refuses an unverified attendee even if the request is
posted directly. Accounts that existed before this change were marked verified
by the migration, so the seeded accounts keep working.

Delivery uses SendGrid's v3 Mail Send API from `lib/email.ts`. Add these to
`.env.local`:

| Variable          | What it is                                          |
| ----------------- | --------------------------------------------------- |
| `SENDGRID_API_KEY`| API key with the Mail Send permission               |
| `EMAIL_FROM`      | A sender address verified in SendGrid               |
| `EMAIL_FROM_NAME` | Optional display name, for example Event Ticketing  |

With no key in development, the message prints as `[email preview] ...` in the
server terminal and the verify page shows the code in a panel marked
**Development only**; nothing pretends an email was delivered. The panel reads a
value written only on the preview path and only outside production, a real send
clears it, and production refuses to run without configuration rather than
pretending. The reset page uses the same preview.

To get the three values:

1. Create a free account at [sendgrid.com](https://sendgrid.com) (Twilio owns
   SendGrid, but it is a separate login and API key).
2. Under **Settings → Sender Authentication**, verify a **Single Sender** — the
   address you want ticket email to come from. Click the link SendGrid emails
   you. For a real deployment, authenticate a domain with SPF and DKIM instead.
3. Under **Settings → API Keys**, create a **Restricted Key** with **Mail Send**
   set to Full Access. Copy it once; it is not shown again.
4. Put the key and the verified address in `.env.local`, then restart the dev
   server. `EMAIL_FROM` is the sender, not the recipient; `EMAIL_FROM_NAME` is
   optional.
5. Register again or press **Send a new code**. The terminal stops printing a
   preview once the keys are loaded. The free plan allows 100 emails a day.

### Discount codes

Each event can carry discount codes at
`/organiser/events/<id>/discounts`, linked from the event's manage page. Codes
are stored uppercase and are unique per event, so `student20` and `STUDENT20`
are the same code. A code is either a percentage from 1 to 100 or a rand amount,
with an optional use limit and an optional expiry in Johannesburg time, and it
can be switched off without deleting it. The list shows active, off, expired
and used-up states from those values.

Checkout takes an optional code at reservation. It is checked against that event
only, the price is quoted from it, and the use is claimed in the payment
transaction rather than the reservation, so an abandoned checkout spends
nothing. One paid booking counts as one use, regardless of how many seats it
buys, and the claim on a limited code is a guarded update so two checkouts
cannot spend the last use twice. Each ticket stores `pricePaidCents` and
`discountCodeId` at the moment of sale: the type's price can change later, but a
receipt cannot. The dashboard adds those snapshots rather than multiplying the
current list price, so revenue reflects what was actually paid.

### Your profile

`/profile`, linked from the header once signed in, shows the account, whether
the email is verified, and the saved cell number. The number is contact
information only; saving a new one does not start a verification flow.

### Forgot password

`/forgot-password`, linked from the sign-in page, takes the email address and
emails a six-digit code to it. The page says the same thing whether or not the
address exists, so it cannot be used to find accounts. The code is stored
hashed, expires after 15 minutes, allows five attempts and can be replaced
after a minute. `/reset-password` takes the code and the new password, which
follows the same rules as registration; a used code is deleted in the same
transaction as the password change.

There are two organisers on purpose. Rule BR-12 says an organiser only reaches
their own events, and that is hard to demonstrate with one of them.

## Who sees what

The role boundary is enforced in the data layer as well as in the navigation, so
a URL typed by hand gets the same answer as a missing link.

| Role | Sees | Cannot reach |
| --- | --- | --- |
| Visitor | The public event list and event pages, read only, with a sign-in prompt in place of the booking form | `/tickets`, `/organiser`, `/admin` |
| Attendee | Their own tickets at `/tickets`, each ticket page, the booking form, checkout, receipts and cancellation. Only payments and tickets they hold, because the attendee id is part of every query | `/organiser` and `/admin` are redirected home |
| Organiser | `/organiser` with their own events, ticket types, publishing, cancellation, check-in and the dashboard for their own events. Another organiser's event is a 404 | Booking, `/tickets` and `/admin`; booking and ticket pages redirect home |
| Admin | `/admin`: every account and role, deactivation, and every event whichever organiser owns it. `/organiser` lists all events under the label "All events" | Booking and `/tickets`; also changing their own role or deactivating themselves |

Two decisions worth naming, because they look like holes until you see the plan:

- **Booking belongs to attendees.** The brief lists reserving under attendees
  and event creation plus the dashboard under organisers, so an organiser or an
  admin has no booking form and no `/tickets` link, and `lib/booking.ts` refuses
  the role outright rather than trusting the missing form. An earlier version of
  the plan's role table said an organiser inherits everything an attendee can;
  that line contradicted the brief and has been corrected. A user whose role
  changes keeps the tickets they already hold in the database, but the attendee
  screens are no longer theirs to open.
- **An admin is not an organiser with extra buttons.** The admin still goes
  through the same event functions, which is why a cancelled event, ticket
  counts and check-in behave identically whoever is signed in; the only bypass
  is the ownership scope.

## Organiser screens

Signed in as an organiser, `/organiser` lists only that organiser's events.
Another organiser's event returns 404 rather than 403, so its existence is not
leaked, and the scoping happens in the query rather than on the page.

| Screen     | Path                             | What it does                                              |
| ---------- | -------------------------------- | --------------------------------------------------------- |
| My events  | `/organiser`                     | Every event you own, split into Upcoming and Past, with status, seats allocated and sold. A past event links straight to its results |
| New event  | `/organiser/events/new`          | Name, venue, times, capacity, description; saved as a draft |
| Manage     | `/organiser/events/[id]`         | Ticket types, publish and cancel                          |
| Edit       | `/organiser/events/[id]/edit`    | The same fields with the current values                   |

The rules behind those screens live in `lib/events.ts`, not in the pages:

- A ticket type's quantity is checked against the seats still unallocated, so
the types can never add up to more than the capacity (BR-02). The read and the
write happen inside one transaction.
- A quantity cannot drop below the tickets already issued on that type, and a
type with any tickets against it cannot be removed, cancelled ones included.
- Publishing needs at least one ticket type and a start time in the future. The
button stays disabled until it does, and the screen lists what is missing.
- Cancelling keeps every row: the event becomes `cancelled` and its valid
tickets become `cancelled` in the same transaction, so they stop working at the
door while the history survives (BR-13).

Times typed into these forms are Johannesburg time. The form converts to UTC
with a fixed +02:00 offset instead of using the server's own time zone, so the
same value is stored wherever the project runs. Prices are typed in rand and
converted to whole cents, so R120.50 is stored as `12050`.

## Attendee screens

The public side needs no account. `/` lists upcoming published events, soonest
first, and `/events/[id]` is the detail page for one of them.

Both use the same gate: published, not cancelled, and still to come. Anything
else is a 404, so a copied link cannot reveal a draft or an event that has been
taken off sale.

The detail page shows the description, the start and end times in Johannesburg
time, the venue, the seats left against the capacity, and a row per ticket type
with its price and the seats left on that type. Seats are counted from the
tickets actually issued rather than from the quantities on the types, so a type
that has sold out says so while the rest of the event keeps selling.

Booking runs in two steps. "Continue to payment" checks the seats and writes a
`pending` payment, which holds them for fifteen minutes. The attendee lands on
`/checkout/<reference>`, a simulated gateway with a fixed test card and one Pay
button. Paying runs the second transaction: the seats are checked again with
this reservation's own hold excluded, a limited discount code is claimed, the
tickets are written and the payment becomes `paid`. A refusal releases the hold
and writes no ticket.

The hold is a timestamp, not a scheduled job: every availability query ignores a
pending payment whose `expiresAt` has passed, so abandoning the checkout returns
the seats by itself. The event page subtracts both sold tickets and live holds,
which is why a seat disappears while someone is paying and comes back if they
leave. One account can hold at most two unpaid reservations at once; a third is
refused until one is paid or released. Reservation and payment attempts are also
rate-limited per account, and the checkout has a **Release seats now** action
that closes the hold immediately instead of waiting for the timer.

Each ticket carries its own code: 128 bits of randomness in Crockford base32
with dashes, which is the string the QR image holds. After payment the code is on
the receipt, and again on `/tickets/[code]`, which draws the QR image.

`/tickets` is the attendee's own record: every ticket they hold, split into
upcoming and past, with valid, used and cancelled shown by a badge, the code
for each, and the check-in time on a used one. The attendee id is part of the
query, so an organiser opening the page sees only the tickets they bought
themselves, even for an event they own (US-10).

Opening a code from that list, or the link shown after booking, goes to
`/tickets/[code]`: the event, the type, the code and a QR image carrying that
code and nothing else. The image is generated on the server as a PNG data URL,
so the page needs no JavaScript to draw it. The lookup is scoped by attendee id
as well as code, so another person's code is a 404 rather than a page that says
it belongs to someone else. Only a valid ticket shows a QR; a used one shows
when it went through, and a cancelled one says it will be refused.

A ticket for an event that has finished is a record rather than a pass: the
page says when it took place, shows no QR and offers no cancellation. The My
tickets list already splits upcoming from past.

A valid ticket can also be **saved as a PNG** of its details and QR, **saved as
a PDF**, and **printed** through the browser. None of it touches the server,
which is the point of having the ticket on the phone: all three work with no
signal at the door.

- The card is drawn once on a canvas, so the PNG, the PDF and the printed sheet
  cannot drift apart.
- The PNG downloads as `ticket-<CODE>.png`; the PDF as the same name with `.pdf`.
- The PDF is written in this repository rather than by a library: one A4 page,
  five objects, the drawing as a JPEG and a cross-reference table. It is a few
  dozen lines for one page, and it keeps the dependency list honest.
- The print stylesheet drops the header, the buttons and the cancellation block,
  so the browser's print dialog puts the ticket on paper — or saves it as a PDF
  itself, if that is the route you prefer.

### Simulated payment and receipts

`/checkout/<reference>` is the payment step. It collects no card details: it
shows the fixed test card, records only `cardLast4 = 4242`, and states plainly
that no money moves. The total comes from the quote stored at reservation, so a
price change during checkout cannot alter it.

Paying is safe against a double submit. The payment row is claimed with a
conditional `pending` -> `paid` update before any ticket is written, so only one
request can issue tickets; a second simultaneous post gets the same paid tickets
and ends at the same receipt, and a SQLite write conflict is retried once and
then read back from the paid row.

`/receipts/<reference>` is the receipt. It shows the payment reference, when it
was paid, the card ending, the line item, any discount, the total and links to
the issued tickets. It is looked up by reference and attendee id together, so
another person's reference is not found. The ticket page links back to its
receipt, and the receipt is also reachable from that page later.

Cancelling a paid ticket writes a simulated refund against both the payment and
the ticket. The payment keeps its original total; the receipt gains a `REF-`
line with the amount and reason, and shows the net paid after refunds. A
three-ticket booking can therefore be refunded one seat at a time. Cancelling a
whole event refunds every unused paid ticket in the same transaction and records
an explicit no-refund line for any paid ticket already used at the door, so the
payment explains the decision instead of looking as if the refund was forgotten.
The refund's unique ticket id makes a repeated cancellation idempotent. No money
moves: the refund row is the record.

A payment is `pending`, `paid`, `expired`, `failed` or `released`. An expired
hold, a released hold or a refused discount shows the reason on the checkout
page rather than a receipt, and the seats stop counting immediately.

### Ticket email

A completed payment emails the tickets. `lib/ticket-email.ts` builds one message
for the whole booking: a PDF per ticket and a single `.ics` calendar invite for
the event. It goes through the same SendGrid adapter as the verification codes,
now with attachments.

The emailed PDF is built on the server, so it cannot use the browser canvas the
on-screen download uses. It is a second, smaller writer: Helvetica text and the
QR matrix drawn as rectangles, no image encoder and no PDF library. It prints
the paid price, so a discounted ticket reads `R96.00 with STUDENT20 (was
R120.00)`.

- A mail failure never fails the payment. The receipt says whether the email
  was sent, printed as a development preview, or could not be sent.
- **Email ticket again** on a My tickets card resends that one ticket, scoped by
  attendee id inside the query, and the page reports the result.

### Cancelling a ticket

A valid ticket has a "Cancel this ticket" disclosure on both the My tickets card
and the ticket page. The rule lives in `lib/cancellation.ts`:

- The ticket is looked up by id and attendee id together, so another person's
  ticket id is not found rather than found and then refused (US-11).
- Cancellation closes 48 hours before the event starts. Inside that window the
  refusal names the moment it closed, for example "Cancellation closed at 19:00
  on 19 November."
- Cancelling changes the status to `cancelled` and, for a paid ticket, writes
  its simulated refund in the same transaction. Nothing is deleted, so the
  history survives. The seat is free again without a counter to decrement,
  because every seat count in the app excludes cancelled tickets (BR-06).
- A ticket already used at the door cannot be cancelled, and a second cancel on
  the same ticket counts as done rather than as an error, so a double click does
  not produce a confusing message.

## Check-in

`/organiser/events/[id]/checkin` is the door, linked from the manage screen of a
published event. Staff type a code or scan it with the camera.

- **US-15**: the code is normalised before lookup, so dashes, spaces and case do
  not matter. Both the bare and the dashed form are tried, which also covers the
  older seeded codes that carry no dashes.
- **US-16**: admission is one conditional update, `updateMany` where the id
  matches and the status is still `valid`, setting `used`, the time and the
  scanner. Two volunteers scanning at the same moment therefore produce exactly
  one admission, because the second update matches no rows.
- **US-17**: a second scan says "Already used at ... by ..." and leaves the
  ticket alone, so the first time and the first scanner survive (BR-08).
- **US-18**: cancelled, unknown, wrong event and outside the window each get
  their own sentence, and none of them change the ticket.
- **US-19**: scanning opens two hours before the start and closes three hours
  after the end. Outside that window the page shows the opening and closing
  times instead of the code box and the camera, so nobody is offered a scan that
  would only be refused; the server action refuses a direct post as well. Inside
  the window the typed code and the camera appear together. A finished event
  never reopens: the page says when it ended and links to the dashboard.

Every scan against a real ticket is written to `check_ins` with its result, the
account and the time. A code that was never issued is the one refusal with no log
row, because the table requires a ticket to point at.

### Scanning with the camera

**US-14**. "Scan with camera" opens the back camera, reads frames with `jsqr`
and submits whatever it decodes through the same form and the same action as a
typed code, so there is one place where a ticket is admitted and one set of
refusals. A code read from a QR is the same string the code box takes.

- The camera is a shortcut, never the only way in. The code box stays on screen
  while the camera runs, and every failure says so: permission refused, no
  camera, a camera busy with another app, or a browser that will not give a page
  the camera at all.
- Chrome can leave the permission request pending for ever when the answer was
  a refusal given earlier, so the wait is capped at ten seconds and the page
  says the camera did not respond rather than sitting on "Starting camera".
- Frames are read on a timer rather than on `requestAnimationFrame`, because
  nothing is drawn on the screen and frames stop altogether in a tab that is
  hidden or dimmed. A scan resumes when the phone comes back.
- The camera is released on every exit: after a successful read, on Stop camera,
  on a failed start, and when the page is left. Nothing keeps the indicator lit.
- A QR carries the ticket code and nothing else, which is what the ticket page
  already draws, so the scanner never sees an event id or a name.

A browser only hands out a camera in a secure context. `http://localhost` counts
as one, so the project works when run as documented; opening it over plain HTTP
on a LAN address does not, and the page says the browser will not give it the
camera rather than failing silently.

## Dashboard

`/organiser/events/[id]/dashboard`, linked from the manage screen, is the
organiser's view of one event (US-20 and US-21).

- Four figures across the top: tickets sold against capacity, checked in with
  its share of sold, seats remaining, and revenue.
- Sold means valid plus used, the same definition the seat counts use everywhere
  else. Cancelled tickets are not sold and carry no revenue; the count is shown
  as a note under the figures so it is visible without being silently added in.
- Revenue is the sum of the `pricePaidCents` snapshots on valid and used
  tickets, so discounts are included and cancelled seats are not. The dashboard
  also shows how much has been refunded, and the revenue equals a payment's
  total minus its recorded refunds; tests assert that agreement after a partial
  and a full refund.
- A per-type table repeats those numbers: price, sold against quantity, checked
  in, seats left and revenue, with a total row.
- The last twenty accepted scans, newest first, with attendee, type, time and
  the volunteer who scanned them. Refused scans stay in `check_ins` but are not
  in this list.
- The event is read through the scoped lookup, so another organiser's dashboard
  is a 404 rather than a page with someone else's numbers. An admin can read any
  event, as with the event screens.
- One grouped query supplies the per-type counts instead of a count per type, so
  the page does not slow down as ticket types are added.

## Admin

`/admin` is only reachable by an admin; the link appears in the header for that
role, and the page redirects anyone else home rather than showing a 403.

- **Roles (US-22)**: every account is listed with a role selector. The role is
  re-read from the database on each request, so a promotion or demotion takes
  effect on the person's next click rather than their next sign-in.
- **Deactivation (US-22)**: a deactivated account cannot sign in, and a session
  cookie issued before deactivation stops working, because every request loads
  the account and an inactive one resolves to nobody. The row, its tickets and
  its scans stay, so deactivation is reversible and history is not broken.
- An admin cannot change their own role or deactivate themselves, which is the
  simplest way to stop the last admin locking the admin screens.
- **Any event (US-23)**: every organiser's events are listed with the sale count,
  upcoming and past together, with a Past tag once an event has ended.
  Cancelling one stops sales and check-in and marks its valid tickets cancelled;
  used tickets keep their check-in record. It shares `cancelEventRecord` with the
  organiser's own cancel, so the two paths cannot drift apart.
- None of this is hidden-button-only: the rules are checked in `lib/admin.ts`, so
  a form posted by hand gets the same refusal as a missing button.

## Tests

`npm test` runs the automated tests with Vitest. They use a separate SQLite
file, `prisma/test.db`, rebuilt from the schema at the start of every run, so a
test run can never touch `prisma/dev.db` or the seed data.

The suite calls the same functions the pages and actions call, against a real
database, so the transactions are exercised rather than mocked:

- **Capacity (BR-02)**: a type that would go past capacity, a type that fills
exactly, every seat allocated, a quantity below the tickets already issued,
cancelled tickets not counting against a reduction, a capacity below what the
types allocate, and removing a type that has tickets on it.
- **Ownership (BR-12)**: another organiser's event is not found, the list
contains only the organiser's own events, a foreign event refuses a new ticket
type, and an admin can see and edit any event.
- **Publishing (US-05)**: the blocker list, publishing with no ticket types,
publishing an event that has already started, publishing a complete draft, and
refusing to publish a cancelled one.
- **Cancellation (US-11, BR-05, BR-06)**: a valid ticket cancels well before the
window, the seat can be booked by someone else straight afterwards, the 48-hour
refusal names the closing time and leaves the ticket valid, another person's
ticket is refused, a used ticket cannot be cancelled, and a second cancel is a
no-op.
- **Check-in (US-15 to US-19)**: admitting a valid ticket and recording the
  scanner, a code typed without dashes in lower case and with punctuation, a
  code too short to be real refused before any query, a second scan refused with
  the first time and name kept, a cancelled ticket refused even while the door is
  shut, an unknown code refused with no log row, a ticket for another event
  named and logged, the window arithmetic including a finish whose three hours
  run past midnight, a scan a minute either side of opening and of closing, the
  refusal log rows naming the scanner, the header counts leaving cancelled
  tickets out, another organiser kept out, and two and three simultaneous scans
  producing exactly one admission.
- **Camera (US-14)**: offered only in a secure context with a camera API, refused
  outside one, and the wording for a refused permission, a missing camera, a
  busy camera, an unexpected failure and a start that never answers — each of
  which still points at the typed code.
- **Admin (US-22, US-23)**: an attendee and an organiser refused every admin
  action, a role saved and an unknown role refused, a missing user refused, an
  admin stopped from changing their own role or deactivating themselves, a
  deactivated account no longer resolving as a session and coming back on
  reactivation, another organiser's event cancelled with its valid tickets and
  used ones untouched, a second cancel changing nothing, and the organiser's own
  cancel still working through the shared transaction.
- **Dashboard (US-20, US-21)**: sold, checked in and remaining across an event,
  revenue at two different prices, the per-type breakdown, cancelled tickets
  excluded from sold and revenue but counted apart, an empty event reading zero,
  accepted scans newest first with attendee, type and scanner, refused scans
  left out, the twenty-scan cap with its ordering, another organiser refused and
  an admin allowed.
- **Roles**: an attendee refused event creation, check-in and the dashboard even
  for a published event, an attendee seeing no events in the organiser list, an
  organiser and an admin refused a booking at the rule, and one attendee's ticket
  staying out of another attendee's list.
- **Saved ticket (US-13)**: the download file names follow the code with the
  dashes removed, with `ticket-code.png` and `ticket-code.pdf` as fallbacks; and
  the generated PDF is checked for its header, trailer, its five objects and a
  cross-reference table whose offsets each point at the object they describe.
- **My tickets (US-10)**: only the signed-in user's tickets come back, an
organiser does not inherit the tickets sold for their event, cancelled and used
tickets stay in the list, and the order follows the event start.
- **Booking (BR-03, BR-04)**: one ticket, three in a single booking, more than
the seats left refused with nothing written, selling the last seat and then a
sold-out refusal, more than six refused, an event that is not on sale, a ticket
type from another event, the event-level backstop when the event itself is full,
and a cancelled ticket returning its seat.
- **Payment and receipts**: a reservation writing a reference and quote but no
  ticket, a live hold blocking another reservation, an expired hold releasing the
  seats, the per-account hold cap and release action, reservation and payment
  rate limits, paying once and paying twice, the receipt carrying the reference,
  total and tickets, another attendee refused the checkout and receipt, a hold
  that has run out refused, a limited code claimed only on payment, an abandoned
  checkout spending no code, and a code switched off mid-checkout releasing the
  seats.
- **Refunds**: a single paid ticket cancelled and shown on the receipt and the
dashboard, a three-ticket booking refunded one seat at a time without touching
the rest, an event-wide cancel refunding unused seats and recording a used seat
as an explicit no-refund, and an individual cancellation followed by an event
cancel that does not refund the same seat twice.

## Database

Eight tables cover the ticket flow: `users`, `events`, `ticket_types`,
`discount_codes`, `payments`, `refunds`, `tickets` and `check_ins`. Two more,
`email_verifications` and `password_resets`, hold the one-time codes. The entity
relationship diagram and the reasoning behind each constraint are in the
project plan (`docs/Mokone_20240514_Project7_ProjectPlan.docx`, section
"Database design").

Two things worth knowing before reading the schema:

- Money is stored as whole cents in an integer, never as a float.
- SQLite has no enum type, so `role`, `status` and `check_ins.result` are text
  columns whose allowed values are enforced in application code.

Seeded values:

| Column             | Allowed values                                                     |
| ------------------ | ------------------------------------------------------------------ |
| `users.role`       | `attendee`, `organiser`, `admin`                                   |
| `users.isActive`   | `true` (signs in), `false` (deactivated, sessions refused)         |
| `events.status`    | `draft`, `published`, `cancelled`                                  |
| `tickets.status`   | `valid`, `cancelled`, `used`                                       |
| `payments.status`  | `pending`, `paid`, `expired`, `failed`, `released`                 |
| `refunds.status`   | `refunded`, `no_refund`                                            |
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
| zod            | Server-side validation of every form | MIT        |
| qrcode         | Drawing the QR image for a ticket    | MIT        |
| jsqr           | Reading a QR code from the camera    | Apache-2.0 |
| vitest         | Running the automated tests          | MIT        |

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
| `docs/Mokone_20240514_Project7_SelectionForm.pdf`  | The same form exported to PDF     |
| `docs/Mokone_20240514_Project7_ProjectPlan.docx`   | Deliverable 2, project plan       |
| `docs/Mokone_20240514_Project7_LogbookWeek1.docx`  | Week 1 logbook wording            |
| `docs/Mokone_20240514_Project7_TechnicalReport.docx` | Deliverable 5, technical report  |
| `docs/Mokone_20240514_Project7_TestEvidence.docx`  | Deliverable 6, manual test table  |
