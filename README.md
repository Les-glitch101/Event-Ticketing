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
in. Student-priced ticket types can additionally require a student card photo
and a confirmed student email that an admin approves before payment. Banking
details are simulated too: a checkout debits an attendee's verified account,
and an event's takings are released to the organiser's verified account when
sales close at the start time. What remains is the recorded presentation: a
live demo followed by a walkthrough of the code, from
`docs/06-demo-video-script.md`. The technical report
(deliverable 5) and the manual test table (deliverable 6) are in `docs/`, and the
plan is in `docs/` as both the `.docx` and a `.pdf` exported from it.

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

If the schema changes after the first install, stop the dev server first, then
run `npm run db:deploy` to apply the new migration and regenerate the Prisma
client. `npm run dev`, `npm run build` and `npm test` also regenerate the client
first, which keeps a stale client from producing a Prisma validation error in
the browser.

A second `npm run dev` does not replace a Next server that is already running.
Next prints the old server's PID and serves the old bundle instead. If a Prisma
error still names fields that are already in `prisma/schema.prisma`, stop every
dev server on port 3000, apply the migration and start from a clean cache:

```bash
npm run db:deploy
npm run dev:clean
```

`dev:clean` removes `.next` (which Next rebuilds) before starting. It does not
touch the database.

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
run. It holds the local SQLite path, a clearly labelled development session
secret and the development key that signs the offline door bundle. Deploying
anywhere real means replacing `SESSION_SECRET` with your own 32+ character
random string; the code refuses to start in production with no secret or with
the committed placeholder. `CHECKIN_SIGNING_KEY` is a base64-encoded ECDSA
P-256 private key (made with
`crypto.generateKeyPairSync("ec", { namedCurve: "P-256" })`) and has to be
replaced for a real deployment for the same reason: a key in a repository is
not a secret. Unlike `SESSION_SECRET` it does not refuse to start, because a
door that stops working at a venue is worse than a weakened signature. Instead,
`instrumentation.ts` logs a warning at startup, and again on the first signed
bundle, when a production build is signing with the committed key. Replacing it
is still a manual step, and the warning says so.

### Security headers

`next.config.ts` sends a Content-Security-Policy on every response, plus
`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
`Referrer-Policy: strict-origin-when-cross-origin` and
`Permissions-Policy: camera=(self)`. The policy allows only the app's own
origin, with `data:` and `blob:` for QR images, student-card photos and the
camera preview, and `'unsafe-inline'` for the styles and bootstrap scripts Next
injects. Development adds `'unsafe-eval'` and a WebSocket for hot reload; a
production build does not. No external script, font or image host is needed, so
none is allowed. `frame-ancestors 'none'` and `X-Frame-Options` are sent by a
production build only: the local preview panel embeds the dev server, and the
development profile has to stay frameable for that.

## Test logins

All seeded accounts use the password `Password123!`.

| Email                  | Role      | Name           |
| ---------------------- | --------- | -------------- |
| admin@example.com      | admin     | Naledi Khumalo |
| organiser@example.com  | organiser | Sipho Dlamini  |
| organiser2@example.com | organiser | Anele Mokoena  |
| attendee@example.com   | attendee  | Thandi Mokoena |
| attendee2@example.com  | attendee  | Karabo Nkosi   |

Thandi is seeded with approved student verification (her card was deleted when
the review was approved) and the student email `thandi@ctutraining.co.za`, so
she can book a Student ticket immediately. Karabo
has submitted a card with `karabo@ctutraining.co.za` and a confirmed OTP, and is
waiting in the approval queue, which gives `/admin/students` something to
review after a fresh seed.

Sign-in works at `/signin`. Sessions are a signed, http-only cookie that lasts
seven days, and the account is re-read from the database on every request, so
deleting a user ends their session at once rather than when the cookie expires.
The cookie also carries the account's `sessionEpoch`, which a password reset
bumps, so a reset signs out every device that was signed in before it. Passwords
are checked with bcrypt at cost 12.

Registration at `/register` always creates an attendee. The role is set on the
server and never read from the form, so nobody can post `role=admin` and promote
themselves. Organiser and admin accounts exist only through the seed script.
The form asks for a cell number and stores it in international form
(`082 123 4567` becomes `+27821234567`), then sends the person to
`/verify-email` for a one-time code (see below). The number is kept as contact
information and is never used to sign in, but changing it later is confirmed by
a code sent to the account email.

### What the server checks

Every rule below runs in the server action, not in the browser, so turning off
JavaScript or editing the DOM changes nothing:

| Field    | Rule                                                        |
| -------- | ----------------------------------------------------------- |
| Name     | 2 to 80 characters after trimming                           |
| Email    | Valid shape, lowercased, unique across accounts             |
| Cell     | South African mobile (06, 07 or 08), stored as `+27...`     |
| Password | 10 to 72 characters, at least one letter and one number     |
| Code     | Six digits, 10-minute life, five attempts, resend after 90 s |
| Sign-in  | One message for a wrong email and a wrong password alike    |

The last row is BR-14 in the plan: a failed sign-in never says which field was
wrong, so the form cannot be used to discover which addresses have accounts.

### Verifying your email

Registration ends on `/verify-email`: a six-digit code is emailed to the address
on the account, and the account is marked verified (`User.emailVerifiedAt`) only
when the right code is entered. The code is stored as a bcrypt hash, expires
after ten minutes, allows five wrong attempts, and can be resent after 90 seconds;
a new code replaces the old one, so an older email stops working. Until the
address is confirmed, every app page redirects back to `/verify-email`, and
booking or cancelling refuses an unverified attendee even if the request is
posted directly. Accounts that existed before this change were marked verified
by the migration, so the seeded accounts keep working.

Delivery uses SendGrid's v3 Mail Send API from `lib/email.ts`. Every screen
that says an email is on its way (a code, a ticket, a receipt) also reminds the
person to check spam or junk, because a filtered message looks exactly like one
that never arrived. Add these to
`.env.local`:

| Variable          | What it is                                          |
| ----------------- | --------------------------------------------------- |
| `SENDGRID_API_KEY`| API key with the Mail Send permission               |
| `EMAIL_FROM`      | A sender address verified in SendGrid               |
| `EMAIL_FROM_NAME` | Optional display name, for example Event Ticketing  |
| `EMAIL_REDIRECT_TO`| Development only: send every message to this address |

For testing with the seeded accounts, set `EMAIL_REDIRECT_TO` to your own
address. Every code, ticket and receipt then goes there instead of to the
account's own address, with `[was <recipient>]` in front of the subject so you
can still tell whose message it is. It is ignored when `NODE_ENV` is
production, so a deployed copy cannot send real mail to the wrong inbox.

With no key in development, the message prints as `[email preview] ...` in the
server terminal and the verify page shows the code in a panel marked
**Development only**; nothing pretends an email was delivered. The panel reads a
value written only on the preview path and only outside production, a real send
clears it, and production refuses to run without configuration rather than
pretending. The reset page uses the same preview.

To get the three values:

1. Create a free account at [sendgrid.com](https://sendgrid.com) (Twilio owns
   SendGrid, but it is a separate login and API key).
2. Under **Settings → Sender Authentication**, verify a **Single Sender**: the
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
with an optional limit on how many bookings may use it (the form labels it
**Maximum bookings**) and an optional expiry in Johannesburg time, and it can be
switched off without deleting it. The list shows active, off, expired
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

### Student verification

A ticket type can be marked **Requires student verification** when an organiser
creates or edits it. Types without the flag are unchanged; the migration flags
the existing types named exactly `Student`.

Verification belongs to the account, not the booking, so it survives across
events and does not consume a seat while the submission waits for review. An
attendee chooses a student card photo and enters their student email under
**Student verification** on `/profile/student`. The card must be a JPEG, PNG or WebP
image no larger than 4 MB; it is stored with the submission so an admin can
compare it with the email. The email can be any valid address, not just
`ctutraining.co.za`, because the domain belongs to the institution, not this
application.

Submitting the card and email sends a six-digit code to that student address.
The status is `email_pending` until the attendee enters the code, then `pending`
while an admin checks the card. Only after the email is confirmed does the
submission join the review queue. A confirmed address can belong to
only one account; the database enforces that with a unique index. The code expires after ten minutes, allows five attempts, and
can be resent after 90 seconds. With SendGrid unconfigured, `/profile/student`
shows the code in a **Development only** panel and the server prints an email
preview.

The status moves through `unverified`, `email_pending`, `pending`, `verified`
and `rejected`. A rejection can be corrected and submitted again, with a fresh
card photo and a fresh code, which puts it back in the queue.

An admin reviews the queue at `/admin/students`, linked from `/admin`. The row
shows the account email, the confirmed student email, the card photo and the
submission time. Approving clears the entry and unlocks flagged Student types
for that attendee; rejecting requires a short reason, records the reviewing admin and shows the reason on the attendee's profile. The queue loads ten submissions per page.

The photo is evidence for one decision, so it is deleted in the same write that
records the decision, for an approval and a rejection alike. The reviewer, the
time and any rejection reason stay; a rejected attendee uploads a new card when
they resubmit. The image is never part of a ticket email or a public page. It
is read only by the attendee's own profile and the admin queue, and the
retention migration clears the photos on accounts reviewed before this rule
existed.

Approval is deliberately not an organiser task. Verification belongs to the
account, not to one event, so an organiser has no reason to see every student's
card and no way to approve someone who will only ever attend another
organiser's events. If verification ever becomes per-event, the organiser can
be brought back into that event's queue.

The check runs before a reservation and again when payment is taken, so a
submission rejected while a checkout is open cannot slip through. An unverified
or pending attendee sees the Student type disabled with a link to their profile,
while Standard and every other unflagged type remain bookable.

### Your profile

`/profile`, linked from the header once signed in, opens on who the account
belongs to: name, role, email, whether the email is verified and the date the
account was made. Under that is a list of settings rows, one line each, instead
of a page of stacked forms. **Cell number**, **Payment account** (organisers see
**Payout account**), **Student verification** for attendees and **Password**
each show their current value (the saved number, the masked bank account, the
student status) and each opens its own page: `/profile/cell-number`,
`/profile/banking`, `/profile/student` or the existing `/forgot-password`.
Student verification and the payout page are role-gated in the pages themselves
as well as in the rows, so a typed URL redirects rather than showing a form the
account cannot use.

A last panel closes the page for the role: attendees get their ticket counts and
next event with a link to `/tickets`, organisers the link to `/organiser` and
admins the link to `/admin`. It only summarises, so the settings list is the
last thing anyone has to scroll past.

The cell number is contact information only and is never used to sign in, but a
change is only applied
after a six-digit code sent to the account email is entered: the pending number
sits in `phone_changes` and the saved number stays as it was until then. The
code expires after ten minutes, allows five attempts and can be replaced after
90 seconds; asking for a different number replaces both the pending number and the
code, so an older email stops working. While a change is waiting, "Use a
different number" clears it and returns to the field with the number that was
typed, so a mistyped digit can be fixed instead of being stuck on the code form;
an expired code is dropped the same way on the next visit. A stolen session
therefore cannot quietly redirect someone's contact details. Student
verification is offered to attendees only, which matches the rule the submission
action enforces, and `/profile/student` sends anyone else back to the profile.

### Forgot password

`/forgot-password`, linked from the sign-in page, takes the email address and
emails a six-digit code to it. The page says the same thing whether or not the
address exists, so it cannot be used to find accounts. The code is stored
hashed, expires after 15 minutes, allows five attempts and can be replaced
after a minute. `/reset-password` takes the code and the new password, which
follows the same rules as registration. Confirming the code spends it and sets
the new password together, and the same write bumps `users.sessionEpoch`, so
every session cookie signed before the reset is refused on its next request.
Every update that changes how someone signs in or where their details are sent
is therefore confirmed by an email code: account email, student email, password
and now the cell number.

There are two organisers on purpose. Rule BR-12 says an organiser only reaches
their own events, and that is hard to demonstrate with one of them.

## Who sees what

The role boundary is enforced in the data layer as well as in the navigation, so
a URL typed by hand gets the same answer as a missing link.

| Role | Sees | Cannot reach |
| --- | --- | --- |
| Visitor | The public event list and event pages, read only, with a sign-in prompt in place of the booking form | `/tickets`, `/organiser`, `/admin` |
| Attendee | Their own tickets at `/tickets`, each ticket page, the booking form, checkout, receipts and cancellation. They can submit a student card photo and student email on `/profile/student`. Only payments and tickets they hold, because the attendee id is part of every query | `/organiser` and `/admin` are redirected home |
| Organiser | `/organiser` with their own events, ticket types, publishing, cancellation, check-in, and the dashboard for their own events. Another organiser's event is a 404 | Booking, `/tickets`, `/admin` and the account-level student queue; booking and ticket pages redirect home |
| Admin | `/admin`: every account and role, deactivation, every event whichever organiser owns it with its dashboard read only, cancel an event for cause, and the student approval queue at `/admin/students` | Booking and `/tickets`; creating, editing or publishing an event, its ticket types, discounts and check-in, which all redirect to `/admin`; also changing their own role or deactivating themselves |

Two decisions worth naming, because they look like holes until you see the plan:

- **Booking belongs to attendees.** The brief lists reserving under attendees
  and event creation plus the dashboard under organisers, so an organiser or an
  admin has no booking form and no `/tickets` link, and `lib/booking.ts` refuses
  the role outright rather than trusting the missing form. An earlier version of
  the plan's role table said an organiser inherits everything an attendee can;
  that line contradicted the brief and has been corrected. A user whose role
  changes keeps the tickets they already hold in the database, but the attendee
  screens are no longer theirs to open.
- **An admin is not an organiser with extra buttons.** An admin oversees the
  accounts and reads every event's dashboard; the writing screens (creating,
  editing, ticket types, discounts and check-in) send an admin back to `/admin`,
  and every writer in `lib/events.ts` refuses the role outright, so a posted form
  gets the same answer as a missing button. The one supervisory write is
  cancelling an event for cause, which runs the same `cancelEventRecord` an
  organiser's cancel does, which is why a cancelled event, its refunds and its
  door behaviour are identical whoever pressed it.

## Fake or fraudulent events

The app sells tickets for an event whose venue, date and capacity someone else has
already agreed, so it cannot verify those facts. Trust rests on three controls it
does own:

- **Accounts are approved, not listings.** Self-registration creates attendees
  only; an organiser account comes from the seed script or an admin promoting a
  user at `/admin`. Nobody can sign up and start selling in the same minute.
- **Cancelling refunds.** `cancelEventRecord` cancels the tickets, stops them at
  the door, and writes a refund against every unused paid ticket (a used one is
  recorded as an explicit no-refund). A complaint can be reversed, not just
  acknowledged.
- **Deactivation is immediate.** `setUserActive` ends every existing session on
  its next request, because `findActiveUser` requires `isActive` and a matching
  `sessionEpoch`, so a repeat offender is stopped rather than warned.

Event-by-event admin review was considered and left out. A review step can only
check the app's own data, and "the venue exists, nobody else has booked it that
day, the capacity is plausible" is satisfied just as easily by a fake event at a
real venue, so it would imply a verification the app cannot perform while gating
every legitimate listing in the suite and the demo. The controls that actually
deter fraud sit at the payment gateway, in settlement holdback, identity before
payout and chargebacks, and the payment here is simulated, so listing fraud is
latent rather than live until a gateway is wired in.

## Organiser screens

Signed in as an organiser, `/organiser` lists only that organiser's events.
Another organiser's event returns 404 rather than 403, so its existence is not
leaked, and the scoping happens in the query rather than on the page.

| Screen     | Path                             | What it does                                              |
| ---------- | -------------------------------- | --------------------------------------------------------- |
| My events  | `/organiser`                     | Every event you own, split into Upcoming and Past, with status, seats allocated and sold. A past event links straight to its results |
| New event  | `/organiser/events/new`          | Name, venue, location, times, capacity, description; saved as a draft |
| Manage     | `/organiser/events/[id]`         | Ticket types, publish and cancel                          |
| Edit       | `/organiser/events/[id]/edit`    | The same fields with the current values                   |

The rules behind those screens live in `lib/events.ts`, not in the pages:

- The location is required and is typed by the organiser: street address and
suburb, so people know exactly which door to use. There is no lookup service, so
nothing can fill the field in with the wrong place. The requirement is enforced
in the form, in the event rules and in the database column, which is `NOT NULL`;
events saved before it was required were given their venue name as the address by
the migration.
- A ticket type's quantity is checked against the seats still unallocated, so
the types can never add up to more than the capacity (BR-02). Every read that
decides the rule sits in the same transaction as the write, including the
capacity check when an event is edited and the count before a type is removed.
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
`/checkout/<reference>`, a simulated gateway with one Pay button that debits
the account saved on the profile, or the details typed there. Paying runs the
second transaction: the seats are checked again with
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

A hold is also visible where it was left. The event page shows **Your seats are
still held**, with the type, quantity, total and the time left, and offers
**Continue to payment** and **Release seats now**. My tickets carries the same
list under **Waiting for payment**, so a hold started on another event is not
lost either, which is what makes the two-hold limit something a person can act
on. Both read `liveHoldsFor`, which filters on `expiresAt` rather than on the
status column: nothing sweeps an abandoned reservation, so a row can still read
`pending` after its fifteen minutes and must not be offered as resumable.
Releasing from My tickets returns there rather than to the event page.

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
  so the browser's print dialog puts the ticket on paper, or saves it as a PDF
  itself, if that is the route you prefer.

### Simulated payment and receipts

`/checkout/<reference>` is the payment step. It collects the account the debit
comes from (the saved one, or the bank, holder, account number and branch code
typed in place), records only the bank and the last four digits, and states
plainly that no money moves. The total comes from the quote stored at
reservation, so a price change during checkout cannot alter it.

Paying is safe against a double submit. The payment row is claimed with a
conditional `pending` -> `paid` update before any ticket is written, so only one
request can issue tickets; a second simultaneous post gets the same paid tickets
and ends at the same receipt, and a SQLite write conflict is retried once and
then read back from the paid row.

`/receipts/<reference>` is the receipt. It shows the payment reference, when it
was paid, the account it came from, the line item, the total and links to
the issued tickets. The line item's unit price is what was charged, so a booking
made with a discount code shows the discounted price per seat rather than a
separate discount row; the total is the same figure the checkout quoted. It is looked up by reference and attendee id together, so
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

### Banking details

Both roles keep one bank account, verified the same way as a cell number: the
details are entered, a six-digit code goes to the account email, and the saved
account changes only when the code comes back. Only the last four digits of the
account number are stored, on the profile, on the pending row and on the
payment, so the app can say "FNB •••• 6789" without ever holding an account
number.

- **Attendees pay from their account.** The checkout uses the saved one, or asks
  for details when there are none. Paying does not require saving them: the
  "save these details" box only starts the email-code step afterwards, and a
  code that never arrives cannot affect a payment that has already committed.
  A free ticket asks for nothing.
- **Organisers are paid into theirs.** The payout account belongs to the
  organiser rather than to one event, so it is set and verified once. The new
  event form, the manage screen and the dashboard point at the profile while it
  is missing; publishing is not blocked, because an account can be added before
  settlement.
- **Settlement is simulated.** Sales close when the event starts, so the
  dashboard's payout panel reads Holding with the net amount (revenue after
  refunds) until then, and Released from the start time onwards. No money moves
  and no transfer is recorded.

A payment stores `bankName` and `bankLast4` at the moment of the debit, so
changing the profile later cannot rewrite an old receipt. Payments written
before this change still show the old test card.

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
  attendee id inside the query, and the page reports the result. Each ticket can
  be emailed once every fifteen minutes: the purchase email starts the wait, the
  button counts it down in minutes, and a failed send does not start one. The
  sixth email in ten minutes across all of one attendee's tickets is refused.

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

`/organiser/events/[id]/checkin` is the only door, linked from the manage
screen of a published event. Staff type a code or scan it with the camera. The
page decides each scan on the device from a signed bundle, so the same screen
works online and offline; there is no second offline page to open first. The
old `/door` address redirects here, so an existing bookmark still lands on the
door.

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

A direct scan through the server-side `scanTicket` function is limited to sixty
a minute per organiser and event, counted in `lib/checkin.ts` before the code is
looked up. Refusals and unknown codes use the same budget, so a scripted client
cannot flood the table, while a volunteer working a door at a few seconds a
ticket never comes near it. A second event has its own budget. The door page
itself sends its scans as a queue through `/api/events/[id]/door-scans`, which is
exempt from that interactive limit because an evening's scans arrive in one
batch; the 200-scan batch cap is what bounds that path.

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

### The offline door

The check-in page is also the offline door: the same `/organiser/events/[id]/checkin`
admits tickets with the network gone. This is a stretch build past the brief:
the plan puts offline check-in out of scope, and what exists is a signed bundle,
a local queue and the sync that sends the queue back. A connection badge at the
top of the page says Online or Offline; the saved-copy and session lines appear
when the phone is offline, so the screen stays the check-in form the rest of the
time.

- **The bundle**: `GET /api/events/[id]/checkin-bundle` returns the event, its
door window, the scanner and every `valid` or `used` ticket. It refuses a
signed-out request (401), a non-manager (403), someone else's event (404) and an
unpublished one (409), and sends `cache-control: no-store`.
- **Why it is signed**: the server signs the payload bytes with ECDSA P-256 from
  `CHECKIN_SIGNING_KEY` and sends the public half alongside them, so the page
  verifies before trusting anything and an edited bundle in browser storage is
  refused. Asymmetric signing rather than a hash means the phone holds no
  signing secret and still cannot forge a ticket.
- **One decision function**: `lib/checkin-decision.ts` decides in the order
  wrong event, cancelled, outside the window, already used, accepted, and both
the server action and the offline page call it, so the wording cannot drift.
  The server keeps the ownership check, the scan rate limit, the `check_ins`
  log and the conditional claim that makes two simultaneous scans safe.
- **The cache**: `public/sw.js` (`door-v5`) stores the check-in page and every
  build file it names as one set from one build, and stores nothing at all if any
  of them could not be fetched. That ordering is the point: a page saved without
  its scripts paints and never hydrates, which is exactly the loading line with
  no form under it. With a connection the server's own page is used, and the
  saved copy answers after a short wait; a sign-in redirect, a captive portal or
  an error page is never stored, so a bad connection cannot erase the door from
  the phone. Build files are fetched while online and read from the cache only
  when offline, so a rebuild cannot hand a live page the previous build's
  scripts. Nothing else is cached, so the app is not silently served stale.
- **Development builds**: `next dev` serves a development page whose client does
  not take over from a saved copy, so an offline reload of the door is only
  exercised by a built app (`npm run build` then `npm start`). Scanning with the
  page already open works in either, because it runs from the saved bundle.
- **The queue**: accepted scans are written to IndexedDB (`door`) with the
  bundle. A second scan of the same code is therefore refused offline with the
  first time and scanner, stored on the phone.
- **The badge**: Online/Offline follows whether the last request to the server
  succeeded, not `navigator.onLine`, because `onLine` stays true on a captive or
  dead LAN.
- **The offline session**: the door works from its saved copy for an hour after
  the last real contact with the server (`lib/door-session.ts`): a successful
  bundle refresh or a successful scan sync both count, and the phone keeps that
  time so an offline reload measures from it. While there is a connection the
  bundle is fetched again every five minutes and on every `online` event, so the
  line reports a recent contact instead of going stale while the phone is
  online. Running past the hour never refuses a scan, because a person at the door
  is not sent away for a phone that is offline. The page only says the copy is
  older than an hour and due a refresh.
- **Sync**: `POST /api/events/[id]/door-scans` replays what the phone kept,
  with the event ownership check first. Every scan carries the id the phone gave
  it (`check_ins.clientScanId`, unique), so a retried or duplicated batch cannot
  admit the same person twice. Each scan is judged at the time it was taken, so
  one inside the door's hours is not refused for syncing after them; a clash
  with another door keeps that door's recorded time and is filed as a refusal
  the organiser sees. A batch is at most 200 scans and is not subject to the
  interactive sixty-a-minute scan limit. The page sends the queue when it
  loads, when the phone says it is back online, after each admission and every
  thirty seconds, because a phone does not always announce a connection.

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

- **Roles (US-22)**: accounts are listed ten to a page with a role selector. The role is
  re-read from the database on each request, so a promotion or demotion takes
  effect on the person's next click rather than their next sign-in.
- **Deactivation (US-22)**: a deactivated account cannot sign in, and a session
  cookie issued before deactivation stops working, because every request loads
  the account and an inactive one resolves to nobody. The row, its tickets and
  its scans stay, so deactivation is reversible and history is not broken.
- An admin cannot change their own role or deactivate themselves, which is the
  simplest way to stop the last admin locking the admin screens.
- **Any event (US-23)**: every organiser's events are listed, ten to a page,
  with the sale count, upcoming and past together, and a Past tag once an event
  has ended. The count is a filtered relation count in the query, so the page
  reads one row per event instead of every ticket sold.
  Cancelling one stops sales and check-in and marks its valid tickets cancelled;
  used tickets keep their check-in record. It shares `cancelEventRecord` with the
  organiser's own cancel, so the two paths cannot drift apart.
- **Student approvals**: `/admin/students` is the account-level queue of card
  photos and confirmed student emails. An admin approves or rejects each one;
  `/organiser/students` no longer exists, and an organiser is refused by the
  review rule even if they post the form directly. The queue is account-level
  because a student may attend events run by several different organisers.
- None of this is hidden-button-only: the rules are checked in `lib/admin.ts`, so
  a form posted by hand gets the same refusal as a missing button.

## Tests

`npm test` runs 280 tests across 31 files with Vitest. They use a separate SQLite
file, `prisma/test.db`, rebuilt from the schema at the start of every run, so a
test run can never touch `prisma/dev.db` or the seed data.

On Windows, `npm test` fails with `EPERM: operation not permitted, rename ...
query_engine-windows.dll.node` if a dev server started from the same folder is
still running: the `pretest` step regenerates the Prisma client, and the running
server holds the engine file open. Stop the dev server, then run the tests. The
database is not affected either way.

The suite calls the same functions the pages and actions call, against a real
database, so the transactions are exercised rather than mocked:

- **Capacity (BR-02)**: a type that would go past capacity, a type that fills
exactly, every seat allocated, a quantity below the tickets already issued,
cancelled tickets not counting against a reduction, a capacity below what the
types allocate, removing a type that has tickets on it, and a capacity change
racing a quantity change so the two cannot over-allocate.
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
- **Offline door (stretch)**: the shared decision function admitting a valid
  ticket and refusing a cancelled one, a ticket for another event, a scan before
  opening and after closing, and an already used ticket with the first time and
  name kept; the bundle payload carrying only valid and used tickets, with the
  door window derived from the event; and the sync replaying a queue, keeping a
  duplicate out, filing a clash with another door and refusing a cancelled
  ticket that was scanned offline.
- **Camera (US-14)**: offered only in a secure context with a camera API, refused
  outside one, and the wording for a refused permission, a missing camera, a
  busy camera, an unexpected failure and a start that never answers, and each
  still points at the typed code.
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
  seats. The live-hold list returns only the signed-in attendee's own open
  reservation, drops one whose fifteen minutes have passed even though the row
  still says pending, drops a released one, and narrows to one event when the
  event page asks.
- **Refunds**: a single paid ticket cancelled and shown on the receipt and the
  dashboard, a three-ticket booking refunded one seat at a time without touching
  the rest, an event-wide cancel refunding unused seats and recording a used seat
  as an explicit no-refund, and an individual cancellation followed by an event
  cancel that does not refund the same seat twice.
- **Student verification**: a card and confirmed student email unlocking a
  flagged Student reservation, an unconfirmed email refused and a pending card
  still refused, admin-only approval with an organiser and attendee both refused,
  a rejected card corrected and resubmitted with a new code, one student email
  refused for a second account, a second check at payment releasing an invalid
  hold, and an unflagged type still bookable without student verification. The suite also covers the database-level student-email uniqueness, the atomic five-attempt cap under parallel guesses, the admin rejection reason and reviewer record, the paginated queue, image-signature detection, and HTML escaping in ticket email.
- **Sign-in limits**: repeated wrong passwords still lock the account, while twelve successful sign-ins in a row do not consume the failure budget.
- **One-time codes**: the same correct code submitted twice at the same moment is spent once for account email, student email and password reset, and the request that loses the race gets a result rather than a server error.
- **Ticket email and resend**: only a valid ticket is emailed, a cancelled or used one is refused with a message rather than sending a code the door would reject, and each ticket can be emailed once every fifteen minutes. The button counts that wait down in minutes, and the sixth email in ten minutes is still refused.
- **Student queue**: a deactivated account is left out of the admin review queue and its count, so an admin is never asked to approve someone who can no longer sign in.
- **Session invalidation**: a token signed before a password reset no longer resolves to the account, while a token issued afterwards does, and the stored password and session version change together.
- **Contact number change**: the saved number stays put until the emailed code is entered, an expired code or the wrong one leaves it alone, asking for a different number replaces the pending one so the older code cannot apply, and a cancelled or expired change is dropped so the form starts over.

## Database

Nine tables cover the ticket flow: `users`, `events`, `ticket_types`,
`discount_codes`, `payments`, `refunds`, `tickets`, `check_ins` and
`bank_accounts`. Five more, `email_verifications`, `password_resets`,
`student_email_verifications`, `phone_changes` and
`bank_account_verifications`, hold the one-time codes for account email,
password reset, student email, a pending cell-number change and pending
banking details. The entity relationship diagram
and the reasoning behind each constraint are in the project plan
(`docs/Mokone_20240514_Project7_ProjectPlan.docx`, section "Database design").
The plan describes the original five-table design; the implemented schema adds
discounts, payments, refunds, bank accounts and the five one-time-code tables
listed above, and the technical report documents the full fourteen-table version.

Three things worth knowing before reading the schema:

- Money is stored as whole cents in an integer, never as a float.
- SQLite has no enum type, so `role`, `status` and `check_ins.result` are text
  columns whose allowed values are enforced in application code.
- `users.studentEmail` is unique when set, so two accounts cannot verify the
  same student address.

Seeded values:

| Column             | Allowed values                                                     |
| ------------------ | ------------------------------------------------------------------ |
| `users.role`       | `attendee`, `organiser`, `admin`                                   |
| `users.studentVerificationStatus` | `unverified`, `email_pending`, `pending`, `verified`, `rejected` |
| `users.isActive`   | `true` (signs in), `false` (deactivated, sessions refused)         |
| `events.status`    | `draft`, `published`, `cancelled`                                  |
| `ticket_types.requiresStudentVerification` | `true` (student card and email required), `false` (no check) |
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

## Known limitations

The technical report's section 9 is the full list, with the reasoning behind
each one. In short:

- The committed `.env` holds a development session secret. Production refuses to
  start with it, so a real deployment must set its own.
- SQLite serialises writes. That suits one door and a few hundred tickets, not a
  busy multi-venue deployment, which would move to Postgres.
- Email needs a SendGrid key. Without one, codes print in the development
  preview only, and there is no SMS fallback.
- Payments and refunds are simulated: a reference, a receipt and refund rows, but
  no gateway, no real debit into or out of an account, and no webhook.
- Rate limits live in process memory, so a restart clears them and two instances
  would not share them.
- The camera needs a secure context; plain HTTP on a LAN address gets no camera
  at all, and the page says so.
- Offline check-in is a cached door that admits from a signed bundle, queues the
  scan on the phone and syncs it when there is a connection. A scan taken online
  on another device is only visible once the bundle is refreshed, a clash keeps
  the door that recorded it first, and there is no way to take a bundle before
  the event is published. The dashboard's scan list stops at 20 entries, which
  is the US-21 requirement.
- A user promoted to organiser loses access to their old tickets, because
  `/tickets` requires the attendee role.

## Documents

| File                                             | What it is                        |
| ------------------------------------------------ | --------------------------------- |
| `docs/Mokone_20240514_Project7_SelectionForm.docx` | Deliverable 1, project selection  |
| `docs/Mokone_20240514_Project7_SelectionForm.pdf`  | The same form exported to PDF     |
| `docs/Mokone_20240514_Project7_ProjectPlan.docx`   | Deliverable 2, project plan       |
| `docs/Mokone_20240514_Project7_ProjectPlan.pdf`    | Deliverable 2, the plan as submitted; exported from that `.docx` |
| `docs/Mokone_20240514_Project7_Logbook.docx`      | The logbook daily log, one row per week at 40 hours |
| `docs/Mokone_20240514_Project7_LogbookWeek1.docx`  | Weekly logbook wording from week 1, kept as worked example |
| `docs/Mokone_20240514_Project7_TechnicalReport.docx` | Deliverable 5, technical report  |
| `docs/Mokone_20240514_Project7_TestEvidence.docx`  | Deliverable 6, manual test table and automated summary |
