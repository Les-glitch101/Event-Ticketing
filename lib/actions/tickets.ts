"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireSignedIn } from "@/lib/access";
import { bookTickets } from "@/lib/booking";
import type { BookingState } from "@/lib/booking-types";
import { RuleError } from "@/lib/events";
import { bookingSchema, fieldErrorsFrom } from "@/lib/validation";

export async function bookTicketsAction(
  _previous: BookingState,
  formData: FormData,
): Promise<BookingState> {
  const user = await requireSignedIn();
  const eventId = String(formData.get("eventId") ?? "");
  const raw = {
    ticketTypeId: String(formData.get("ticketTypeId") ?? ""),
    quantity: String(formData.get("quantity") ?? ""),
  };

  const parsed = bookingSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFrom(parsed.error.issues), fields: raw };
  }

  let codes: string[];
  try {
    const tickets = await bookTickets(
      user,
      eventId,
      parsed.data.ticketTypeId,
      parsed.data.quantity,
    );
    codes = tickets.map((ticket) => ticket.code);
  } catch (error) {
    if (error instanceof RuleError) {
      return { error: error.message, fields: raw };
    }
    throw error;
  }

  revalidatePath("/");
  revalidatePath(`/events/${eventId}`);
  redirect(`/events/${eventId}?booked=${encodeURIComponent(codes.join(","))}`);
}
