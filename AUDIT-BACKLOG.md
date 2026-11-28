# Audit backlog

Everything found in the full-project audit, ordered so that each section can be
worked top to bottom. The fixes are committed on `main`; each entry keeps the
reasoning so a later change can be judged against it.

Legend: **bug** means a confirmed defect with a reproducible failure.
**hardening** means the behaviour is correct but too easy to break.
**brief** means a gap against the Project Plan (`docs/Mokone_20240514_Project7_ProjectPlan.docx`).
**stretch** is a plan stretch goal that is not built.

---

## 1. Confirmed defects

### 1.1 One-time codes can be consumed twice (bug — fixed 19 November)

`lib/email-verification.ts`, `lib/student-verification.ts`, `lib/actions/password-reset.ts`.

All three verify a code by hashing/selecting the row, then finishing with a
transaction that updates the account and deletes the code row. Two requests that
arrive together with the *same correct* code both pass the check; the second
`delete` throws Prisma `P2025` and the user sees a server error page instead of
success or "that code was already used".

Reproduced with parallel calls against `prisma/test.db`:

- `verifyEmailCode` twice at once → one `{ok:true}`, one `P2025`.
- `verifyStudentEmailCode` twice at once → same.

Fix: claim the row first with a conditional `deleteMany`/`updateMany` inside the
transaction and branch on `count`, so a second request is idempotent
("already used, sign in again") rather than a 500. Add parallel-correct-code
tests for all three flows.

- [x] account email verification
- [x] student email confirmation
- [x] password reset
- [x] regression tests, then update test totals in README and both docx tables

### 1.2 Resend emails a cancelled or used ticket (bug — fixed 19 November)

`lib/actions/tickets.ts` (`resendTicketEmailAction`), `lib/ticket-email.ts`
(`emailTicketsByIds`).

The query is scoped by `attendeeId` but not by ticket status, so the button (or a
posted id) will mail a QR code for a cancelled ticket — a code the door will
refuse, but the attendee sees a valid-looking ticket. There is also no throttle,
so the action is a free mail relay to the account's own address.

- [x] restrict resend to `valid` tickets, with a clear refusal otherwise
- [x] per-user/per-ticket rate limit (reuse `lib/rate-limit.ts`)

The filter lives in `emailTicketsByIds`, so the purchase email uses it too. The
button now only appears on a valid ticket, and five sends per ten minutes are
allowed before the throttle answers.

### 1.3 Student review queue shows deactivated accounts (bug — fixed 19 November)

`lib/student-verification.ts` (`pendingStudentWhere`).

The predicate filters role, status, email, image and confirmation but not
`isActive: true`, so an admin can approve a deactivated attendee, and the queue
count is inflated. The list query and the count share the predicate, so one fix
covers both.

- [x] add `isActive: true` and a test that a deactivated submission disappears

### 1.4 Admin tables need a sideways scroll on a phone (bug — fixed 20 November)

`app/(app)/admin/page.tsx`, `app/globals.css`.

At 390px the People table was 660px wide inside a 316px panel, and Every event
needed 496px. Both wrappers scroll, so no data was lost and the page itself did
not overflow, but the role selector, its Save button, the status badge and the
Cancel action all started off-screen, and nothing told the reader that the panel
scrolled sideways.

Both tables now carry `data-cards`, and under 40rem the rows become cards: the
row heading is the card title, every other cell prints its column name from
`data-label`, and the action sits on its own right-aligned line. The change is
scoped to those two tables, so the dashboard and ticket tables keep their
ordinary layout, and nothing changes above 40rem. Measured at 390px after the
change: the document does not scroll sideways, both wrappers are 316/316, and no
select or button sits past the viewport edge; at 1280px both tables are back to
their normal `table` display with the header row shown.

- [x] stack a row into a card under 40rem, so the role and the action are never
      off-screen

---

## 2. Hardening

### 2.1 Capacity check reads outside the locking transaction (hardening — fixed 19 November)

`lib/events.ts` (`updateTicketType`), and the booking path in `lib/booking.ts`.
Ticket-type sums and capacity are read in several places; `addTicketType` already
read inside an interactive transaction, `updateTicketType` mixed a transaction
with an `event` object loaded earlier, and `updateEvent` summed the allocation
before opening one. Under SQLite this is mostly safe because writes serialise,
but the reads that decide the rule should all happen inside the same
transaction as the write.

`findOwnedEvent` and `allocatedSeats` now take the client, so the event, its
status, its ticket types and the tickets against them are read with `tx` inside
the transaction that writes: adding a type, editing one, removing one, editing
the event's capacity and publishing it. The booking path already did this. The
concurrency test runs a capacity change and a quantity change together; with the
old read-before-write it reliably ended with 10 seats allocated on an 8-seat
event, and with the change the second write refuses inside its own transaction.

- [x] move every capacity read into the writing transaction
- [x] add a parallel "two tabs" test (capacity change against a quantity change)

### 2.2 Password reset leaves existing sessions alive (hardening — fixed 19 November)

`lib/session.ts`, `lib/password-reset.ts`.

The cookie is stateless and signed for seven days, so resetting a password did
not sign out an attacker holding a stolen cookie. The token now carries the
account's `sessionEpoch` and `findActiveUser` compares it with the stored value
in the same read that enforces `isActive`. `applyNewPassword` writes the hash and
bumps the version together, so the reset that changes the password is also the
write that ends the others. Tokens minted before the field existed read as zero,
which is the column default, so no one is signed out until a reset happens.

- [x] schema field, migration, bump on reset and on password change
- [x] test that an old token is refused after a reset

No password-change screen exists yet; `applyNewPassword` is the one place a
password is written, so a later change form gets the bump for free.

### 2.2a Contact-number changes needed no proof of identity (hardening — fixed 19 November)

`lib/actions/profile.ts`, `lib/phone-change.ts`.

The profile form wrote `users.phone` straight from the POST, so a stolen session
could quietly redirect the account's contact details. Nothing is sent to that
number, so the practical risk was low, but the project rule is that a change to
how the account is reached is confirmed by email. A new number now waits in
`phone_changes` with a hashed six-digit code sent to the account email; the saved
number changes only when the code is entered. Same limits as the other flows:
ten minutes, five attempts, a minute between sends, and a conditional delete so a
code cannot be spent twice or by two requests at once.

- [x] pending-change table, migration and `lib/phone-change.ts`
- [x] profile request and confirm forms, resend through the same action
- [x] tests that the old number survives a wrong or expired code
- [x] a way out of the code form: cancel keeps the typed number for editing, and
      an expired request is dropped on the next profile visit

With this, every path that changes a credential or a contact detail is
explicitly confirmed by an emailed code: the account email, the student email,
the password (reset already used a code) and the cell number.

### 2.3 Admin event list loads every ticket (hardening — fixed 19 November)

`lib/admin.ts` (`listAllEvents`), `app/(app)/admin/page.tsx`.

The admin page loaded every event with all of its tickets and counted them in
JavaScript. Correct, but the query grew with total sales. A filtered relation
count (`_count: { select: { tickets: { where: … } } }`) now returns the sold
figure with the event, and both tables are paged ten at a time with counts and
links that keep the other section's page. A page number past the end falls back
to the last page rather than showing an empty table.

- [x] aggregate counts in the query
- [x] paginate `listUsers` and `listAllEvents`

### 2.4 Door scans are unthrottled (hardening — fixed 19 November)

`lib/checkin.ts`. Every scan writes a `check_ins` row, including refusals. A
jammed or scripted client can flood the table. Codes are 128-bit random, so
guessing is not the risk; write volume is.

`scanTicket` now takes at most sixty scans a minute per organiser and event,
counted before the code is looked up so refusals and unknown codes use the same
budget. The check sits with the scan rule rather than in the server action, so
the form, the camera and any direct caller pass through it, and the refusal is a
`RuleError` the action already turns into a message. Sixty a minute is far above
a volunteer's pace and low enough to stop a loop. The technical report's known
issue 7 now says the scans are capped and why the limit lives in the rule.

- [x] per-organiser/per-event scan limit (in `scanTicket`, not the action)
- [x] document the choice in the report's known issues

### 2.5 In-memory rate limits

`lib/rate-limit.ts`. Counters live in a `Map`, so a restart clears them and two
instances would not share them. This is already documented as a limitation;
record it as the first thing to move to Redis/Upstash if the app ever runs
multi-instance. No change needed while the deployment is one process.

### 2.6 Production security headers (hardening — fixed 19 November)

`next.config.ts` set `allowedDevOrigins` and the server-action body limit only.
Tickets and profile pages carry personal data.

`headers()` now sends a policy on every route: a CSP restricted to the app's own
origin (`data:` and `blob:` for QR images, student-card photos and the camera
preview, `'unsafe-inline'` for Next's styles and bootstrap scripts, and
development only: `'unsafe-eval'` and a WebSocket for hot reload), plus
`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` with
`frame-ancestors 'none'`, `Referrer-Policy: strict-origin-when-cross-origin` and
`Permissions-Policy: camera=(self)`. Nothing in the app loads a third-party
script, font or image, so the policy needs no external host. The two frame
protections are production-only, because the editor's preview panel embeds the
development server; `next start` was checked to send them and the dev server was
checked not to.

- [x] `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`/frame-ancestors, a CSP that still allows the camera and the QR library

### 2.7 Student card storage policy (hardening — fixed 19 November)

`lib/student-verification.ts`. The image is a base64 data URL in SQLite, visible
to the attendee and the admin queue. Correct for the project, but there was no
retention rule: an approved or rejected card stayed forever.

The image is now cleared in the same update that records the decision, so an
approval and a rejection both end its life; the reviewer, the time and the
rejection reason remain, and a rejected attendee uploads a new card on
resubmission. A migration applies the same rule to accounts reviewed before the
change. The image is only ever selected by the attendee's profile and the admin
queue — never by a ticket email, a ticket page or a receipt — and the profile no
longer claims a photo is "on file" after the review has closed.

- [x] delete the image once reviewed, with a migration for existing rows
- [x] confirm the image is not included in a ticket email or a public page

---

## 3. Brief and Project Plan conformance

Checked story by story against the plan. These are the items that do not yet
match the document.

### 3.1 Code format and the `check_ins.result` enum (brief — fixed 19 November)

BR-11/US-12 say codes are base32 with dashes. `lib/checkin.ts` also accepts
undashed codes, and `prisma/checkin` enumerates `unknown` as a result, but an
unknown code cannot be logged because there is no ticket row to point at. The
behaviour is deliberate; the documents now say so rather than leaving it to be
inferred:

- the plan's data dictionary for `check_ins.result` states that `unknown` is
  allowed for completeness but never stored, and why;
- the technical report's decision 7 adds that entry accepts dashed or undashed
  codes in any case with stray spaces (which also covers the seed's older
  undashed codes) while codes are generated dashed.

- [x] update the plan/technical report so the accepted code variants and the missing `unknown` log row are stated, not implied

### 3.2 Test totals in the planning document (fixed 19 November)

The plan's testing section said "Twenty-two automated tests" and its test table
stops at T-22. README and the technical report say 220 across 26 files.

The plan keeps its T-22 table as the week-1 baseline and now says so: the
introduction states that every planned case is still covered, that the delivered
suite is 290 tests across 32 files as at 27 November 2026, and points at section
8 of the technical report for the per-file breakdown. Replacing the table with
197 extra rows would misrepresent what was planned.

- [x] decide whether the plan stays frozen as the week-1 deliverable (then say so in the report) or is re-exported with the current count — frozen table, current count stated

### 3.3 Library table names a library that is not used (fixed 19 November)

The plan listed `@zxing/browser`; the implementation uses `jsqr`
(`package.json`, check-in page). The plan's library paragraph and table now name
`jsqr`, whose Apache-2.0 licence the table already showed. The report's only
mention of `@zxing/browser` is a decision row naming it as the rejected
alternative, which is correct and was left alone.

- [x] correct the library table in the plan

### 3.4 Document exports (both fixed 28 November)

The report's known issue says the plan `.docx`/`.pdf` need re-exporting after the
role-table correction.

Both are now current. The corrected `.docx` was already in place; the PDF was
re-exported from it on 28 November through Word's own PDF export, not a
substitute converter. The re-export was checked against the old file: 17 pages
either way, but the organiser row now reads "Book tickets" under *Cannot do*
rather than "Everything an attendee can", and the plan carries the current
test totals. An earlier note here said this was blocked on a converter; that was
wrong — Word was installed, and `ExportAsFixedFormat` does the job.

- [x] re-export `ProjectPlan.pdf` from the corrected `.docx`
- [x] remove the old "still the old export" line from the report's known issues

### 3.5 README had no known-issues section (fixed 19 November)

The technical report has a full one (section 9); the README did not, so a reader
who only opened the repository saw no limitations.

A short "Known limitations" section now sits before the document table and
points at section 9 for the reasoning.

### 3.6 Test evidence pointed at a screenshot the repository does not carry (fixed 28 November)

Deliverable 6 asks for the automated results as a screenshot or output. The
evidence document said the screenshot "is `docs/img/test-run.png`", and `docs/img/`
is ignored by Git, so a reader of the submitted folder had neither the image nor
the output: the docx contained no images at all.

The run of `npx vitest run --silent` at commit `6c8dd44` (32 files, 290 tests,
exit 0) is now embedded in the document, with a short table of its numbers beside
it, and the reference to the ignored path is gone. The image is the capture made
from the command's own output with the colour codes stripped, the same way the
earlier one was made.

- [x] embed the automated run in `Mokone_20240514_Project7_TestEvidence.docx`
- [x] point the text at the embedded figure instead of `docs/img/`

### 3.7 The README still described the plan PDF as stale (fixed 28 November)

The re-exported PDF left two claims behind: the "Current state" paragraph said
the `.pdf` still needed re-exporting, and the documents table still labelled it
the old export. Both now describe the plan as submitted.

A cold-clone run was done the same day to check the README's own instructions:
`git clone`, `npm ci`, `npm run db:deploy`, `npm run db:seed`, `npm run dev` and
`npm test` all succeed from an empty folder, and the pages it served were the
seeded ones. `npm test` failed once with `EPERM ... query_engine-windows.dll.node`
because a dev server from the same folder was still running; the README now says
to stop it first.

- [x] correct both README claims about the plan PDF
- [x] add the Windows Prisma-lock note to the tests section

- [x] add a short "Known limitations" section to README pointing at the report

### 3.6 Scope items from the plan that are genuinely out of scope

Confirmed absent and correctly so, listed here so nothing gets "rediscovered" as
a defect: seat selection, multi-day and recurring events, waiting lists, native
apps, analytics beyond one event, real payments, refunds and invoices, SMS.
Do not build these.

---

## 4. Stretch goals — status against the plan

| Goal | Plan effort | Status | What is left |
| --- | --- | --- | --- |
| Discount codes | 1 day | **Built** | Percent and fixed amount, per-event unique code, max uses, expiry, active switch, organiser screen. Missing: an attendee cannot see why a code was refused beyond the generic booking error, and there is no admin-wide code view. |
| Ticket emailed as a PDF | 1 day | **Built** | Hand-built PDF with a vector QR, HTML and text parts, `.ics` invite, preview mode without a provider. Missing: real provider delivery is untested (no key), and there is no bounce/failure queue. |
| Simulated payment with Stripe test mode | 2 days | **Partly built** | The plan's *intent* is met by the simulated gateway: reference, receipt, per-ticket refund rows, no card form. Stripe test mode itself is **not** used — no webhook, no pending-until-confirmed state. |
| Offline check-in that syncs | 3 days | **Built** | An ECDSA-signed event bundle, a cached check-in page at `/organiser/events/[id]/checkin` that admits with no network, one decision function shared with the server action, an IndexedDB queue, and a sync through `/api/events/[id]/door-scans` that replays the queue. Every scan carries the id the phone gave it (unique in `check_ins`), so a retried batch admits once; a clash with another door keeps that door's time and is filed as a refusal. Not built: a bundle for an unpublished event, and any way to see a scan taken on another device without refreshing the bundle. |

Optional next steps, only if there is time:

- [ ] Stripe test-mode payment behind the existing `reserveTickets`/`payReservation` seam, with the booking left pending until confirmation
- [ ] discount-code refusal messages surfaced on the booking form
- [x] signed offline scan bundle (20 November)
- [x] sync path and conflict rules for a scan that arrives twice (26 November):
      a client scan id unique per device scan, each scan judged at the time it was
      taken, and a clash filed as a refusal that keeps the first door's record

---

## 5. Verification still owed

Not defects, but claims the project cannot currently make.

- [ ] camera scanner on a physical phone (only a synthetic stream has been tested)
- [x] offline door in a production build at 390px, 20 November (the separate
      `/door` page, since merged into `/checkin`): the service worker cached the
      door and every chunk it references, the page reloaded with the network off
      and showed OFFLINE, `TIX7K4M9Q2XR` was admitted from the cached bundle, a
      second submit was refused with the first time and scanner, the page said
      "1 scan saved on this device, waiting to sync", and the database afterwards
      still had the ticket `valid` with no check-in. The online-again state was
      not re-confirmed in that run.
- [x] merged door, 26 November, production build in a headless browser: with the
      connection cut the badge read Offline and the form stayed usable; an offline
      reload showed the form rather than "Loading the saved tickets for this
      door..." after `public/sw.js` was changed to store the page and its build
      files as one verified set; restoring the connection returned it to Online
      and reloaded cleanly. Not done: a real scan through this harness, and any
      test on a physical phone.
- [~] browser pass: signed in as the seeded attendee, admin and organiser and
      checked `/profile` (phone change end to end, cancel and prefill), `/admin`
      (both pager sections, page 2, links keeping the other page) and the
      check-in page (admission, then an already-used refusal with the time and
      scanner's name). The redirect matrix as a whole is still checked by hand.
- [~] mobile width, 20 November: `/profile` as attendee (592px) and organiser
      (390px) is one column, the role panel last, and the page does not scroll
      sideways; `/admin` at 390px keeps the page in bounds and both tables show
      every column as a card (§1.4); the check-in page fits at
      390px in its closed state. The live door — code box, camera and scan
      result — was not seen at phone width because both seeded events' scan
      windows were shut. The countdown next to the door showed its placeholder
      ("less than a minute") instead of "23 hours" in the preview tunnel even
      though the function returns the right figure when called directly, so
      client hydration in that tunnel could not be confirmed.
- [x] the phone-change success message never reached the screen: the confirm
      action returned it, but the code form unmounted when the pending row was
      deleted, so the new number appeared with no confirmation. The confirm
      action now redirects to `/profile?phoneSaved=1` and the page shows
      "Your cell number is updated." — seen in the browser.
- [ ] SendGrid delivery with a real key
- [ ] `npm audit` — 8 high advisories, all in build/test tooling (`deepmerge-ts` via the Prisma CLI config, `picomatch` via Vitest/Vite); fixing them means Prisma 7/8 or Vitest 3, so they stay until an upgrade window
- [ ] CI: no pipeline runs `tsc --noEmit`, `npm test` and `npm run build`

---

## Suggested order

1. ~~§1.1 code consumption race~~, ~~§1.2 resend status and throttle~~, ~~§1.3 queue `isActive`~~
2. ~~§2.2 session invalidation~~, ~~§2.2a contact-number codes~~, ~~§2.6 headers~~
3. ~~§2.1 capacity reads~~, ~~§2.3 admin aggregates~~
4. ~~§2.4 scan throttle~~, ~~§2.7 card retention~~, §3 documents and README limitations
5. §5 verification items as they become possible
