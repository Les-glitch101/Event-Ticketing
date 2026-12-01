"use server";

import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";

import { requireOrganiser } from "@/lib/access";
import { parseSastDateTime } from "@/lib/datetime";
import type { EventState, TicketTypeState } from "@/lib/event-types";
import {
  RuleError,
  addTicketType,
  cancelEvent,
  createEvent,
  findOwnedEvent,
  publishEvent,
  removeTicketType,
  updateEvent,
  updateTicketType,
  type EventInput,
} from "@/lib/events";
import { eventSchema, fieldErrorsFrom, ticketTypeSchema } from "@/lib/validation";

function revalidateEvent(eventId: string) {
  revalidatePath("/");
  revalidatePath("/organiser");
  revalidatePath(`/organiser/events/${eventId}`);
}

function readEventForm(formData: FormData) {
  return {
    title: String(formData.get("title") ?? ""),
    venue: String(formData.get("venue") ?? ""),
    location: String(formData.get("location") ?? ""),
    description: String(formData.get("description") ?? ""),
    startsAt: String(formData.get("startsAt") ?? ""),
    endsAt: String(formData.get("endsAt") ?? ""),
    capacity: String(formData.get("capacity") ?? ""),
  };
}

type ParsedEvent =
  | { ok: true; value: EventInput }
  | { ok: false; state: EventState };

function parseEvent(
  raw: ReturnType<typeof readEventForm>,
  { requireFutureStart }: { requireFutureStart: boolean },
): ParsedEvent {
  const parsed = eventSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      state: { fieldErrors: fieldErrorsFrom(parsed.error.issues), fields: raw },
    };
  }

  const startsAt = parseSastDateTime(raw.startsAt);
  const endsAt = parseSastDateTime(raw.endsAt);
  const fieldErrors: Record<string, string> = {};

  if (!startsAt) {
    fieldErrors.startsAt = "Enter the date and time the doors open.";
  }
  if (!endsAt) {
    fieldErrors.endsAt = "Enter the date and time the event ends.";
  }
  if (startsAt && endsAt && endsAt <= startsAt) {
    fieldErrors.endsAt = "The event has to end after it starts.";
  }
  if (requireFutureStart && startsAt && startsAt <= new Date()) {
    fieldErrors.startsAt = "Choose a start time in the future.";
  }
  if (Object.keys(fieldErrors).length > 0) {
    return { ok: false, state: { fieldErrors, fields: raw } };
  }

  return {
    ok: true,
    value: {
      title: parsed.data.title,
      venue: parsed.data.venue,
      location: parsed.data.location,
      description: parsed.data.description ? parsed.data.description : null,
      startsAt: startsAt as Date,
      endsAt: endsAt as Date,
      capacity: parsed.data.capacity,
    },
  };
}

export async function createEventAction(
  _previous: EventState,
  formData: FormData,
): Promise<EventState> {
  const user = await requireOrganiser();
  const raw = readEventForm(formData);
  const parsed = parseEvent(raw, { requireFutureStart: true });
  if (!parsed.ok) {
    return parsed.state;
  }

  let eventId: string;
  try {
    const event = await createEvent(user, parsed.value);
    eventId = event.id;
  } catch (error) {
    if (error instanceof RuleError) {
      return { error: error.message, fields: raw };
    }
    throw error;
  }

  revalidatePath("/organiser");
  redirect(`/organiser/events/${eventId}`);
}

export async function updateEventAction(
  _previous: EventState,
  formData: FormData,
): Promise<EventState> {
  const user = await requireOrganiser();
  const eventId = String(formData.get("eventId") ?? "");
  const raw = readEventForm(formData);

  const event = await findOwnedEvent(user, eventId);
  if (!event) {
    notFound();
  }

  // A published event that has already started can still have its details
  // corrected; a draft cannot be saved with a start time that has passed.
  const parsed = parseEvent(raw, {
    requireFutureStart: event.status === "draft",
  });
  if (!parsed.ok) {
    return parsed.state;
  }

  try {
    await updateEvent(user, eventId, parsed.value);
  } catch (error) {
    if (error instanceof RuleError) {
      return { error: error.message, fields: raw };
    }
    throw error;
  }

  revalidateEvent(eventId);
  redirect(`/organiser/events/${eventId}`);
}

function readTicketTypeForm(formData: FormData) {
  return {
    name: String(formData.get("name") ?? ""),
    price: String(formData.get("price") ?? ""),
    quantity: String(formData.get("quantity") ?? ""),
    requiresStudentVerification:
      formData.get("requiresStudentVerification") === "on",
  };
}

export async function addTicketTypeAction(
  _previous: TicketTypeState,
  formData: FormData,
): Promise<TicketTypeState> {
  const user = await requireOrganiser();
  const eventId = String(formData.get("eventId") ?? "");
  const raw = readTicketTypeForm(formData);

  const parsed = ticketTypeSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFrom(parsed.error.issues), fields: raw };
  }

  try {
    await addTicketType(user, eventId, {
      name: parsed.data.name,
      priceCents: parsed.data.price,
      quantity: parsed.data.quantity,
      requiresStudentVerification: parsed.data.requiresStudentVerification,
    });
  } catch (error) {
    if (error instanceof RuleError) {
      return { error: error.message, fields: raw };
    }
    throw error;
  }

  revalidateEvent(eventId);
  return { saved: true };
}

export async function updateTicketTypeAction(
  _previous: TicketTypeState,
  formData: FormData,
): Promise<TicketTypeState> {
  const user = await requireOrganiser();
  const eventId = String(formData.get("eventId") ?? "");
  const typeId = String(formData.get("typeId") ?? "");
  const raw = readTicketTypeForm(formData);

  const parsed = ticketTypeSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFrom(parsed.error.issues), fields: raw };
  }

  try {
    await updateTicketType(user, eventId, typeId, {
      name: parsed.data.name,
      priceCents: parsed.data.price,
      quantity: parsed.data.quantity,
      requiresStudentVerification: parsed.data.requiresStudentVerification,
    });
  } catch (error) {
    if (error instanceof RuleError) {
      return { error: error.message, fields: raw };
    }
    throw error;
  }

  revalidateEvent(eventId);
  return { saved: true };
}

// The forms below submit without JavaScript, so a rule refusal comes back as a
// query string the page renders rather than as a returned state object.
export async function removeTicketTypeAction(formData: FormData) {
  const user = await requireOrganiser();
  const eventId = String(formData.get("eventId") ?? "");
  const typeId = String(formData.get("typeId") ?? "");

  try {
    await removeTicketType(user, eventId, typeId);
  } catch (error) {
    if (error instanceof RuleError) {
      redirect(
        `/organiser/events/${eventId}?problem=${encodeURIComponent(error.message)}`,
      );
    }
    throw error;
  }

  revalidateEvent(eventId);
  redirect(`/organiser/events/${eventId}`);
}

export async function publishEventAction(formData: FormData) {
  const user = await requireOrganiser();
  const eventId = String(formData.get("eventId") ?? "");

  let warning: string | null = null;
  try {
    // Advisory only: the event is live either way, so the page shows this
    // afterwards rather than refusing the publish.
    warning = (await publishEvent(user, eventId)).warning;
  } catch (error) {
    if (error instanceof RuleError) {
      redirect(
        `/organiser/events/${eventId}?problem=${encodeURIComponent(error.message)}`,
      );
    }
    throw error;
  }

  revalidateEvent(eventId);
  redirect(
    warning
      ? `/organiser/events/${eventId}?warning=${encodeURIComponent(warning)}`
      : `/organiser/events/${eventId}`,
  );
}

export async function cancelEventAction(formData: FormData) {
  const user = await requireOrganiser();
  const eventId = String(formData.get("eventId") ?? "");

  try {
    await cancelEvent(user, eventId);
  } catch (error) {
    if (error instanceof RuleError) {
      redirect(
        `/organiser/events/${eventId}?problem=${encodeURIComponent(error.message)}`,
      );
    }
    throw error;
  }

  revalidateEvent(eventId);
  redirect(`/organiser/events/${eventId}`);
}
