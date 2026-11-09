import { redirect } from "next/navigation";

import { isManager } from "@/lib/events";
import { getCurrentUser, type SessionUser } from "@/lib/session";

// Pages and actions both start here. Someone signed out is sent to the sign-in
// page; an attendee is sent home rather than shown a 403, because the organiser
// screens are not part of their interface.
export async function requireManager(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }
  if (!isManager(user)) {
    redirect("/");
  }
  return user;
}
