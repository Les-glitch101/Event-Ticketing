"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAttendee } from "@/lib/access";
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
import { bookingSchema, fieldErrorsFrom } from "@/lib/validation";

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

// The simulated gateway. It is a button, not a card form: no card details are
// collected, and only the fixed test card's last four digits are recorded.
export async function payReservationAction(formData: FormData) {
  const user = await requireAttendee();
  const reference = String(formData.get("reference") ?? "");

  let ticketIds: string[];
  let alreadyPaid: boolean;
  try {
    const result = await payReservation(user, reference);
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

  if (alreadyPaid) {
    redirect(`/receipts/${encodeURIComponent(reference)}`);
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

  redirect(`/receipts/${encodeURIComponent(reference)}?email=${email}`);
}

// The explicit way out of a pending hold. It is a plain form post so it works
// without JavaScript, and a refusal comes back on the checkout page.
export async function releaseReservationAction(formData: FormData) {
  const user = await requireAttendee();
  const reference = String(formData.get("reference") ?? "");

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
