"use server";

import { revalidatePath } from "next/cache";

import { requireOrganiser } from "@/lib/access";
import { scanTicket } from "@/lib/checkin";
import type { CheckInState } from "@/lib/checkin-types";
import { RuleError } from "@/lib/events";

// The result goes back as state rather than through a redirect, so a scan does
// not put the code in the address bar where a refresh would scan it again.
export async function scanTicketAction(
  _previous: CheckInState,
  formData: FormData,
): Promise<CheckInState> {
  const user = await requireOrganiser();
  const eventId = String(formData.get("eventId") ?? "");
  const code = String(formData.get("code") ?? "");

  try {
    const result = await scanTicket(user, eventId, code);
    revalidatePath(`/organiser/events/${eventId}`);
    return { result };
  } catch (error) {
    if (error instanceof RuleError) {
      return { error: error.message };
    }
    throw error;
  }
}
