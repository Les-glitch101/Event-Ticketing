import { redirect } from "next/navigation";

import { isAdmin } from "@/lib/admin";
import { isManager } from "@/lib/events";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, type SessionUser } from "@/lib/session";

// Pages and actions both start here. Someone signed out is sent to the sign-in
// page; an attendee is sent home rather than shown a 403, because the organiser
// screens are not part of their interface.
// Anyone with an account can book, so this only checks that someone is signed
// in. The role checks stay in requireManager.
export async function requireSignedIn(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }
  return user;
}

// Reading the organiser side. An organiser sees their own events; an admin may
// read every event's dashboard, but not the screens that change one. Those ask
// requireOrganiser instead.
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

// Running an event is the organiser's work. An admin account exists to oversee
// accounts and events, so anything that creates, edits, publishes or cancels
// asks for this: an admin is sent to the overview, an attendee home.
export async function requireOrganiser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }
  if (user.role === "admin") {
    redirect("/admin");
  }
  if (user.role !== "organiser") {
    redirect("/");
  }
  return user;
}

// Booking, tickets and cancellation are the attendee's side. An organiser or an
// admin reaching for them is sent home, the same way an attendee is sent home
// from the organiser screens. The rules behind these pages check the role too.
export async function requireAttendee(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }
  if (user.role !== "attendee") {
    redirect("/");
  }

  // The layout hides the app from an unconfirmed account; this repeats the rule
  // for the actions, which can be posted to directly.
  const account = await prisma.user.findUnique({
    where: { id: user.id },
    select: { emailVerifiedAt: true },
  });
  if (account && !account.emailVerifiedAt) {
    redirect("/verify-email");
  }

  return user;
}

// US-22 and US-23. The admin screens are the one place a manager is not enough.
export async function requireAdmin(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) {
    redirect("/signin");
  }
  if (!isAdmin(user)) {
    redirect("/");
  }
  return user;
}
