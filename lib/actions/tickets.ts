"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAttendee } from "@/lib/access";
import {
  requestBankDetails,
  savedBankAccount,
  type BankDetailsInput,
} from "@/lib/bank-accounts";
import { lastFour, type Payer } from "@/lib/bank-rules";
import {
  payReservation,
  releaseReservation,
  reserveTickets,
} from "@/lib/booking";
import { cancelMyTicket } from "@/lib/cancellation";
import { formatMinutesLeft } from "@/lib/countdown";
import type { BookingState } from "@/lib/booking-types";
import { RuleError } from "@/lib/events";
import { takeRateLimit } from "@/lib/rate-limit";
import { emailTicketsByIds } from "@/lib/ticket-email";
import {
  noteTicketEmailSent,
  releaseTicketEmailCooldown,
  takeTicketEmailCooldown,
  ticketEmailWaitSeconds,
} from "@/lib/ticket-email-rules";
import {
  bankDetailsSchema,
  bookingSchema,
  fieldErrorsFrom,
} from "@/lib/validation";

export async function bookTicketsAction(
  _previous: BookingState,
  formData: FormData,
): Promise<BookingState> {
  const user = await requireAttendee();
  const eventId = String(formData.get("eventId") ?? "");
  const raw = {
    ticketTypeId: String(formData.get("ticketTypeId") ?? ""),
    quantity: String(formData.get("quantity") ?? ""),
    discountCode: String(formData.get("discountCode") ?? ""),
  };

  const parsed = bookingSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFrom(parsed.error.issues), fields: raw };
  }

  let reference: string;
  try {
    const reserved = await reserveTickets(
      user,
      eventId,
      parsed.data.ticketTypeId,
      parsed.data.quantity,
      parsed.data.discountCode || null,
    );
    reference = reserved.reference;
  } catch (error) {
    if (error instanceof RuleError) {
      return { error: error.message, fields: raw };
    }
    throw error;
  }

  // The reservation holds the seats, so the event page's seats-left count has
  // already changed. The tickets themselves wait for the payment step.
  revalidatePath("/");
  revalidatePath(`/events/${eventId}`);
  redirect(`/checkout/${encodeURIComponent(reference)}`);
}

// The simulated gateway. It debits a bank account rather than a card: the post
// carries either the saved account or freshly typed details, and only the bank
// and last four digits are recorded on the payment.
export async function payReservationAction(formData: FormData) {
  const user = await requireAttendee();
  const reference = String(formData.get("reference") ?? "");

  // The page posts either the saved account or freshly typed details. Both
  // become a two-field snapshot; the account number itself is never kept.
  let payer: Payer | null = null;
  let typed: BankDetailsInput | null = null;

  if (formData.get("useSaved") === "1") {
    const saved = await savedBankAccount(user.id);
    if (!saved) {
      redirect(
        `/checkout/${encodeURIComponent(reference)}?problem=${encodeURIComponent(
          "Add your banking details before paying.",
        )}`,
      );
    }
    payer = { bankName: saved.bankName, accountLast4: saved.accountLast4 };
  } else if (formData.get("bankName")) {
    const parsed = bankDetailsSchema.safeParse({
      bankName: String(formData.get("bankName") ?? ""),
      accountHolder: String(formData.get("accountHolder") ?? ""),
      accountNumber: String(formData.get("accountNumber") ?? ""),
      branchCode: String(formData.get("branchCode") ?? ""),
    });
    if (!parsed.success) {
      const message =
        parsed.error.issues[0]?.message ?? "Check your banking details.";
      redirect(
        `/checkout/${encodeURIComponent(reference)}?problem=${encodeURIComponent(
          message,
        )}`,
      );
    }
    typed = parsed.data;
    payer = {
      bankName: typed.bankName,
      accountLast4: lastFour(typed.accountNumber),
    };
  }

  let ticketIds: string[];
  let alreadyPaid: boolean;
  try {
    const result = await payReservation(user, reference, payer);
    ticketIds = result.tickets.map((ticket) => ticket.id);
    alreadyPaid = result.alreadyPaid;
  } catch (error) {
    if (error instanceof RuleError) {
      redirect(
        `/checkout/${encodeURIComponent(reference)}?problem=${encodeURIComponent(error.message)}`,
      );
    }
    throw error;
  }

  revalidatePath("/");
  revalidatePath(`/checkout/${reference}`);
  revalidatePath(`/receipts/${reference}`);
  revalidatePath("/tickets");

  // Asking to save the details is a separate step from paying: the payment
  // has already committed, so a code that cannot be sent must not turn a
  // successful purchase into an error page.
  const saveRequested = formData.get("saveBank") === "1";
  let bank: "sent" | "preview" | "failed" | null = null;
  if (saveRequested && typed) {
    try {
      const result = await requestBankDetails(user.id, typed);
      bank = result.preview ? "preview" : "sent";
    } catch (error) {
      console.error(
        "Bank details confirmation failed:",
        error instanceof Error ? error.message : error,
      );
      bank = "failed";
    }
  }
  const bankQuery = bank ? `&bank=${bank}` : "";

  if (alreadyPaid) {
    redirect(`/receipts/${encodeURIComponent(reference)}${bankQuery}`);
  }

  // The payment is already committed, so a mail failure must not turn a
  // successful purchase into an error page. The receipt reports the outcome.
  let email: "sent" | "preview" | "failed" = "failed";
  try {
    const result = await emailTicketsByIds(user.id, ticketIds);
    email = result.delivered ? "sent" : "preview";
    // The purchase email counts as the first send, so "Email ticket again" waits
    // fifteen minutes like any other resend.
    for (const ticketId of ticketIds) {
      noteTicketEmailSent(ticketId);
    }
  } catch (error) {
    console.error(
      "Ticket email failed:",
      error instanceof Error ? error.message : error,
    );
  }

  redirect(
    `/receipts/${encodeURIComponent(reference)}?email=${email}${bankQuery}`,
  );
}

// The explicit way out of a pending hold. It is a plain form post so it works
// without JavaScript, and a refusal comes back on the checkout page.
export async function releaseReservationAction(formData: FormData) {
  const user = await requireAttendee();
  const reference = String(formData.get("reference") ?? "");
  // Only the two pages that draw a hold may ask to come back to themselves,
  // so a posted value cannot turn this into a redirect to anywhere.
  const returnToTickets = formData.get("returnTo") === "tickets";

  let eventId: string;
  try {
    const result = await releaseReservation(user, reference);
    eventId = result.eventId;
  } catch (error) {
    if (error instanceof RuleError) {
      redirect(
        `/checkout/${encodeURIComponent(reference)}?problem=${encodeURIComponent(error.message)}`,
      );
    }
    throw error;
  }

  revalidatePath("/");
  revalidatePath(`/events/${eventId}`);
  revalidatePath(`/checkout/${reference}`);
  revalidatePath("/tickets");
  if (returnToTickets) {
    redirect("/tickets?released=1");
  }
  redirect(`/events/${eventId}?released=1`);
}

// Resending is scoped by attendee inside the query, exactly like reading a
// ticket, so posting someone else's id finds nothing to send. The query also
// keeps cancelled and used tickets out. A short per-user window stops the button
// from being used as a mail relay while still allowing a genuine retry.
const RESEND_LIMIT = 5;
const RESEND_WINDOW_MS = 10 * 60 * 1000;

export async function resendTicketEmailAction(formData: FormData) {
  const user = await requireAttendee();
  const ticketId = String(formData.get("ticketId") ?? "");

  const limit = takeRateLimit(
    `ticket-resend:${user.id}`,
    RESEND_LIMIT,
    RESEND_WINDOW_MS,
  );
  if (!limit.allowed) {
    const minutes = Math.max(1, Math.ceil(limit.retryAfterSeconds / 60));
    const message = `Too many ticket emails. Try again in about ${minutes} ${minutes === 1 ? "minute" : "minutes"}.`;
    redirect(`/tickets?problem=${encodeURIComponent(message)}`);
  }

  // Fifteen minutes per ticket, on top of the attendee-wide cap: one ticket's
  // email can be asked for, then has to wait, and another ticket is unaffected.
  const wait = ticketEmailWaitSeconds(ticketId);
  if (wait > 0) {
    redirect(
      `/tickets?problem=${encodeURIComponent(
        `Wait ${formatMinutesLeft(wait)} before emailing this ticket again.`,
      )}`,
    );
  }
  const cooldown = takeTicketEmailCooldown(ticketId);
  if (!cooldown.allowed) {
    redirect(
      `/tickets?problem=${encodeURIComponent(
        `Wait ${formatMinutesLeft(cooldown.retryAfterSeconds)} before emailing this ticket again.`,
      )}`,
    );
  }

  let resent: "sent" | "preview";
  try {
    const result = await emailTicketsByIds(user.id, [ticketId]);
    resent = result.delivered ? "sent" : "preview";
  } catch (error) {
    // Nothing was sent, so the wait should not apply to the next attempt.
    releaseTicketEmailCooldown(ticketId);
    // A cancelled or used ticket is a rule refusal the attendee can understand,
    // not a delivery failure, so it comes back with its own wording.
    if (error instanceof RuleError) {
      redirect(`/tickets?problem=${encodeURIComponent(error.message)}`);
    }
    console.error(
      "Ticket resend failed:",
      error instanceof Error ? error.message : error,
    );
    redirect(
      `/tickets?problem=${encodeURIComponent("We could not email that ticket. Try again in a moment.")}`,
    );
  }

  redirect(`/tickets?resent=${resent}`);
}

// Like the organiser forms, this submits without JavaScript, so a refusal comes
// back as a query string the tickets page renders rather than as returned
// state. The button is only drawn on a valid ticket, but the rule is what
// actually decides.
export async function cancelTicketAction(formData: FormData) {
  const user = await requireAttendee();
  const ticketId = String(formData.get("ticketId") ?? "");

  let code: string;
  try {
    const cancelled = await cancelMyTicket(user, ticketId);
    code = cancelled.code;
  } catch (error) {
    if (error instanceof RuleError) {
      redirect(`/tickets?problem=${encodeURIComponent(error.message)}`);
    }
    throw error;
  }

  revalidatePath("/");
  revalidatePath("/tickets");
  revalidatePath(`/tickets/${code}`);
  redirect(`/tickets?cancelled=${encodeURIComponent(code)}`);
}
