"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAttendee } from "@/lib/access";
import { bookTickets } from "@/lib/booking";
import { cancelMyTicket } from "@/lib/cancellation";
import type { BookingState } from "@/lib/booking-types";
import { RuleError } from "@/lib/events";
import { emailTicketsByIds } from "@/lib/ticket-email";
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

  let codes: string[];
  let ticketIds: string[];
  try {
    const tickets = await bookTickets(
      user,
      eventId,
      parsed.data.ticketTypeId,
      parsed.data.quantity,
      parsed.data.discountCode || null,
    );
    codes = tickets.map((ticket) => ticket.code);
    ticketIds = tickets.map((ticket) => ticket.id);
  } catch (error) {
    if (error instanceof RuleError) {
      return { error: error.message, fields: raw };
    }
    throw error;
  }

  // The booking is already committed, so a mail failure must not turn a
  // successful reservation into an error page. The event page reports which
  // of the three outcomes happened.
  let email: "sent" | "preview" | "failed" = "failed";
  try {
    const result = await emailTicketsByIds(user.id, ticketIds);
    email = result.delivered ? "sent" : "preview";
  } catch (error) {
    console.error(
      "Ticket email failed:",
      error instanceof Error ? error.message : error,
    );
  }

  revalidatePath("/");
  revalidatePath(`/events/${eventId}`);
  redirect(
    `/events/${eventId}?booked=${encodeURIComponent(codes.join(","))}&email=${email}`,
  );
}

// Resending is scoped by attendee inside the query, exactly like reading a
// ticket, so posting someone else's id finds nothing to send.
export async function resendTicketEmailAction(formData: FormData) {
  const user = await requireAttendee();
  const ticketId = String(formData.get("ticketId") ?? "");

  let resent: "sent" | "preview";
  try {
    const result = await emailTicketsByIds(user.id, [ticketId]);
    resent = result.delivered ? "sent" : "preview";
  } catch (error) {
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
