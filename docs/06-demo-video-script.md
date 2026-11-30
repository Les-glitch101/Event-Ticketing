# Demo video script: Event Ticketing with QR Check-in

Deliverable 7 of the brief. **Target runtime 7:25**, inside the 5–8 minute window.
Every click below uses the label that is actually on screen, and every rule
quoted (door window, 48-hour cut-off, publish blockers) is the one in the code.

The demo tells one story with one event, because one continuous booking makes the
numbers agree at the end: create it → price it → publish it → discount it → book
three seats → pay → download a ticket → cancel one seat and refund it → move the
start time forward → work the door → cut the network → read the dashboard → review
the accounts as admin.

---

## Before you record (about ten minutes)

1. **Reset the data**, so the counts in the video are the ones written here:

   ```bash
   npm run db:reset -- --force
   npm run db:seed
   ```

2. **Start the dev server with the email key blank**, so verification codes and
   ticket emails print in the terminal where you can show them:

   ```bash
   SENDGRID_API_KEY= npm run dev
   ```

   Keep that terminal visible in a second window, at a readable font size. The
   bank-account code and the ticket-email preview both appear there.

3. **Two signed-in windows, not one.** The cookie is per browser profile, so an
   attendee and an organiser cannot be signed in at once in the same window.
   - Window A, normal Chrome: the attendee, `attendee@example.com`.
   - Window B, Chrome incognito (or Edge): the organiser, `organiser@example.com`.
   - `admin@example.com` is signed in later in window B after signing the
     organiser out.
   - All seeded accounts use `Password123!`.

4. **Browser setup.** Window at about 1440 wide, zoom 100–110%, bookmarks bar
   hidden, DevTools closed (you open it once, deliberately, for the offline beat).
   On a second monitor keep this script open.

5. **Number sheet to keep beside you.** Say these, and check them against the
   screen; if the app rounds a cent differently, keep the shape of the sentence
   ("three hundred and sixty less the discount") rather than the exact figure.

   | Thing | Value |
   | --- | --- |
   | Event | Riverside Quiz Night, The Lab Braamfontein, capacity 30 |
   | Ticket types | Standard R120 × 20, Student R80 × 10 (needs the student check) |
   | Discount | `DEMO10`, 10 percent |
   | Booking | 3 × Standard = R360, less R36, paid R324 |
   | One cancelled seat | refunds R108, receipt reads **Partially refunded**, net R216 |
   | After the door | sold 2 of 30, checked in 2, remaining 28, revenue R216, refunded R108 |

6. **Two things worth knowing before you press record.**
   - The seeded Jazz Night is dated 21 November, so it is already past and will
     not be on the public list. The list may look short; that is correct, and the
     event you are about to create is the one the video follows.
   - The payout block reports the revenue the dashboard shows, which already
     excludes a refunded seat, so with the numbers in this script it reads **R216
     is held until …**, not R108. If you re-record from an older build, check
     that figure before keeping the optional beat.

---

## Shot 1 · 0:00–0:15 · Cold open, signed out

**Window A. Home page, top of the list.**

*Do:* nothing. Let the page sit, or scroll slowly past the event cards.

*Say:*
> "A student society sells tickets over WhatsApp and keeps the buyer list in a
> spreadsheet. At the door, two volunteers scroll it on a phone looking for a
> name, and nobody can tell whether a ticket has already walked in. This is the
> replacement: one record per ticket, one scan at the door. Project 7: Event
> Ticketing with QR Check-in."

---

## Shot 2 · 0:15–0:55 · Registration, validation, sign in

**Window A.**

*Do:*
1. Click **Create account** in the header.
2. Fill Name `Test Attendee`, Email `test@example.com`, Cell number `082 123 4567`,
   Password `password`.
3. Click **Create account**. Point the cursor at the red message under Password,
   **Use at least 10 characters.** The letter and number rules are the next two
   it checks, one at a time.
4. Correct the password to `Password12345` and click **Create account**. Land on
   the page that asks for the six-digit code for the account email; hold there a
   beat. (The code is printed in the terminal.)
5. Click **Sign out**, then **Sign in**, fill `attendee@example.com` /
   `Password123!`, click **Sign in**.

*Say:*
> "New accounts are attendees only, organiser and admin accounts come from the
> seed script, so nobody can promote themselves. A weak password is refused on the
> server, with the reason beside the field rather than a generic error page. A new
> account also confirms its email before it can book. I'll sign in as the seeded
> attendee, whose address is already confirmed."

---

## Shot 3 · 0:55–1:05 · What an attendee sees

**Window A, still signed in as the attendee.**

*Do:* click the **Event Ticketing** brand to return to the list. Hover one card.

*Say:*
> "This is the public list: published events that haven't started, with seats left
> and the cheapest price. A draft never appears here. Today's list is short, so
> I'll build the event from the organiser's side."

---

## Shot 4 · 1:05–2:15 · Organiser: create, price, publish, discount

**Window B. Sign in as `organiser@example.com`.**

*Do:*
1. Click **My events**, then **New event**.
2. Event name `Riverside Quiz Night`; Venue `The Lab, Braamfontein`.
3. Click **Find address from venue**. If it fills the address, leave it; if it
   offers choices, pick the Braamfontein one; if it finds nothing, type
   `1 Juta Street, Braamfontein, Johannesburg`.
4. **Doors open**: three days from today, 19:00. **Ends**: 22:00.
5. **Capacity** `30`. Description: `Five rounds, a bar, and a prize that is mostly glory.`
6. Click **Create draft**.
7. On the manage page, pause on **Before this can be published**: it says there
   is nothing to sell yet, and on the greyed out **Publish event**.
8. Under **Add a ticket type**: Name `Standard`, **Price in rand** `120.00`,
   **Seats** `20`, click **Add ticket type**.
9. Again: Name `Student`, price `80.00`, seats `10`, tick **Requires student
   verification**, click **Add ticket type**.
10. Click **Publish event**. Let the green notice land.
11. Click **Discount codes**, then under **Create a code**: Code `DEMO10`,
    **Type** `Percentage off` (which relabels the value field **Percentage off**):
    `10` there, **Maximum uses** `5`, click **Create code**.

*Say:*
> "As an organiser: a new event is a draft, and publishing is blocked while there
> is nothing to sell: the list names the reason instead of leaving a dead button.
> The venue name gets the street address from OpenStreetMap, and the address stays
> editable. Ticket types cannot add up to more than the capacity, though they do not
> have to fill it: twenty Standard at a hundred and twenty and ten Student at
> eighty fills all thirty seats. The Student type carries a flag, so buyers need an
> approved student card before it can be reserved. Then a discount code, ten
> percent, five uses."

---

## Shot 5 · 2:15–3:05 · Attendee: book, discount, pay

**Window A. Click the brand, refresh, open Riverside Quiz Night.**

*Do:*
1. Point at the **30 left** badge and the two ticket types.
2. **Ticket type** `Standard R120 (20 left)`; **Tickets** `3`; **Discount code**
   `DEMO10`.
3. Click **Continue to payment**.
4. On the checkout, show the order table: Standard × 3 at R108 each, the ten
   percent already off the unit price, and **TOTAL R324**.
5. Fill **Bank** `FNB`, **Account holder's name** `Thandi Mokoena`,
   **Account number** `1234567890`, **Branch code** `250655`, tick **Save these
   details to my profile**.
6. Click **Pay R324 (simulated)**. Wait for the receipt page.

*Say:*
> "Three Standard seats, and the code comes off the whole booking, one use, three
> seats. Checkout is a simulated gateway: no money moves, and only the last four
> digits of the account are ever stored. Ticking save sends a code to the account
> email, the same confirmation every credential change gets."

---

## Shot 6 · 3:05–3:45 · Receipt, tickets, QR, downloads

**Window A, on the receipt.**

*Do:*
1. Point at **Payment receipt**, the reference, `Paid from FNB •••• 7890`, and the
   total.
2. Click **My tickets** at the bottom, then open the first ticket in the list. This
   is the one the door will admit in shot 9, so leave it alone.
3. Show the QR image and the printed code beside it.
4. Click **Save ticket as PNG**, then **Save ticket as PDF**. Show both downloads
   in the browser's download shelf (or open the PDF).
5. Optional: click **Print ticket** and show the print preview with no header or
   buttons.

*Say:*
> "The receipt is the record of the test transaction, and the reference identifies
> it. Every seat has its own code, and the code becomes a QR image. The PNG and
> the PDF are drawn in the browser from that image, so a ticket can be saved on a
> train with no signal, and printing gives the ticket and nothing else."

---

## Shot 7 · 3:45–4:15 · Cancel one seat, and the refund

**Window A, on the ticket page.**

*Do:*
1. Go back to **My tickets** and open a **different** ticket from the one in shot 6.
   This is the seat that gets cancelled and refused at the door.
2. Open **Cancel this ticket**, click **Yes, cancel this ticket**.
3. You land back on My tickets with the notice **Ticket … is cancelled and the
   seat is back on sale.**; open that ticket to point at the red notice saying it
   has no working code.
4. Click the receipt reference, or open **My tickets → receipt**, and show
   **Partially refunded**, the **Refunds** table with its reference and reason, and
   the net figure.

*Say:*
> "Cancellation closes forty-eight hours before the start, and the page says so.
> Cancelling returns the seat to sale and refunds that one seat; the receipt
> turns to partially refunded, with its own reference and the reason recorded, and
> the other two seats are untouched."

---

## Shot 8 · 4:15–4:35 · Move the event forward so the door can be shown

**Window B. My events → Riverside Quiz Night → Edit details.**

*Do:* set **Doors open** to fifteen minutes from now, leave **Ends** two hours
after it, click **Save changes**. Back on the manage page, point at the
**Check-in** button appearing.

*Say:*
> "The door opens two hours before the start and closes three hours after the end,
> so to show it today I'll bring the start forward. Same times drive the door
> window and the published listing."

---

## Shot 9 · 4:35–5:40 · The door: four verdicts

**Window B. Click Check-in. Badge should read Open.**

*Do:*
1. Show the **Ticket code** box, the **Check in** button and the **Scan with
   camera** button (on a desktop it may read **Camera needs HTTPS** or **Camera
   not available**; that is fine).
2. Paste the **cancelled** ticket's code, press **Check in** → *Cancelled ticket*.
3. Type `ZZZZZZZZZZZZ` and press **Check in** → *Unknown code*.
4. Paste the shot 6 ticket's code → *Admitted*, with attendee, type and code.
5. Paste the same code again → *Already used*, with the time and who scanned it.

*Say:*
> "Codes can be typed or scanned; the dashes are added as you type. A cancelled
> ticket gets its own answer, not a generic failure. An unknown code is refused
> without revealing whether anything exists. Then a real ticket: admitted, with
> the attendee and the type. And the same code a second time: already used, with
> the time and the volunteer who took it. That is a single conditional update in
> the database, so two scans arriving together cannot both win."

---

## Shot 10 · 5:40–6:10 · The network goes away

**Window B, check-in page, still on screen.**

*Do:*
1. Open DevTools (**F12**), **Network** tab, set **Offline**.
2. Point at the badge flipping to **Offline** and the **Saved tickets from …**
   line.
3. Paste the code of the **last untouched ticket** (the one not yet at the door),
   press **Check in** → *Admitted*, and the "1 person was admitted offline on this
   phone" line.
4. Set the network back to **Online**. Wait for the queue line: *1 scan reached the
   server…*

*Say:*
> "The phone keeps a signed copy of the tickets and decides on the device, so the
> door keeps working with no signal. The signature means a phone can check a
> bundle but cannot forge one. The scan is queued with the time it was taken, and
> it reaches the server on its own the moment the connection returns."

---

## Shot 11 · 6:10–6:45 · Dashboard

**Window B. Back to the event, then Dashboard.**

*Do:* point at each figure in turn: **Tickets sold 2 of 30**, **Checked in 2**,
**Seats remaining 28**, **Revenue R216** with the refunded note. Then the **By
ticket type** table and **Recent check-ins**.

*Say:*
> "Sold, checked in, remaining and revenue, with the refunded seat already out of
> the sold count and the revenue, so the two figures describe the same thing. The
> per-type table breaks it down, and the recent scans name the attendee, the type
> and the volunteer."

*Optional (+25s):* on the organiser's **Profile**, click the **Payout account**
row (it reads **Not saved yet** until the details are confirmed), add the account
details, take the code from the terminal, confirm it, then go back to the event
dashboard and show **Payout** with its **Holding** badge and the "R216 is held
until …" line naming the release time. It matches the revenue above, because the
refund is already out of both figures.

---

## Shot 12 · 6:45–7:15 · Admin, and the rules under the buttons

**Window B. Sign out, sign in as `admin@example.com`, click Admin.**

*Do:*
1. Show **Accounts and events**: the People table with the role selects and the
   **Deactivate** button, then the Every event table.
2. Click **Deactivate** on `test@example.com` (the account registered in shot 2) →
   the badge turns **Deactivated**.
3. Click **Student approvals**, approve Karabo Nkosi → the queue drops to zero.
4. In the address bar, type the organiser's own door path while still signed in as
   admin: it opens, because an admin may run any event.
5. Optional (+10s): in window A as the attendee, type `/organiser` in the address
   bar and show it landing back on the home page.

*Say:*
> "An admin sees every account and every event, whichever organiser owns it.
> Roles change here, and deactivation ends a session on the next request instead
> of deleting an account its tickets still point at. Student cards are checked
> against the confirmed student email, and a rejection has to carry a reason. And
> the role rules are in the data layer: typing an organiser address as an
> attendee sends you home, because a hidden button is not the rule."

---

## Shot 13 · 7:15–7:25 · Close

**Window A. Home page.**

*Do:* nothing, or a slow scroll of the list.

*Say:*
> "One ticket, one door, one scan, with two hundred and ninety automated tests
> behind it. That's Project 7."

---

## If something goes wrong

| Symptom | Fix |
| --- | --- |
| Check-in badge says **Closed** | The event start is more than two hours away, or the event already finished. Re-do shot 8: edit **Doors open** to fifteen minutes from now. |
| **Publish event** is greyed out | Read the **Before this can be published** list; it names the blocker. It is either no ticket types (or all with zero seats), or a start time that has already passed. |
| Cancel is refused with "Cancellation closed at…" | The event starts inside 48 hours. Create the event further out than three days, or cancel earlier in the recording. |
| The event is missing from the attendee's list | It is a draft, it was cancelled, or its start has passed. Check the badge on the manage page. |
| The door says *This device has no signed bundle for this event yet* | The check-in page has not been opened once while online. Load it, wait for the badge, then cut the network. |
| The camera button reads **Camera not available** or **Camera needs HTTPS** | Expected on a machine without a camera, or without HTTPS. The typed box is the path to demo; say so. |
| Codes are long to type | Open the ticket in window A, select the code, copy it, paste it into the door in window B. The input re-formats it. |
| The bank-save code never arrives | `SENDGRID_API_KEY` is set, or the server was started without it blank. Restart with `SENDGRID_API_KEY= npm run dev` and read the terminal. |

---

## After recording

- Re-run `npm test` and say the count in the closing line only if it still passes;
  it is 290 now.
- Check the video shows, without narration carrying it: the QR, the two
  refusals at the door, the offline badge, and the dashboard figures.
- If the recording runs over 8:00, cut in this order: shot 3, the Student ticket
  type, shot 12 step 2, the print preview. Do not cut the door verdicts or the
  dashboard: those are the brief's core.
