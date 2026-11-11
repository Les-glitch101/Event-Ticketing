"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/access";
import { cancelEventAsAdmin, setUserActive, setUserRole } from "@/lib/admin";
import { RuleError } from "@/lib/events";

function backToAdmin(problem?: string) {
  return problem
    ? `/admin?problem=${encodeURIComponent(problem)}`
    : "/admin";
}

export async function changeRoleAction(formData: FormData) {
  const user = await requireAdmin();
  const userId = String(formData.get("userId") ?? "");
  const role = String(formData.get("role") ?? "");

  try {
    await setUserRole(user, userId, role);
  } catch (error) {
    if (error instanceof RuleError) {
      redirect(backToAdmin(error.message));
    }
    throw error;
  }

  revalidatePath("/admin");
  redirect(backToAdmin());
}

export async function setActiveAction(formData: FormData) {
  const user = await requireAdmin();
  const userId = String(formData.get("userId") ?? "");
  const active = String(formData.get("active") ?? "") === "true";

  try {
    await setUserActive(user, userId, active);
  } catch (error) {
    if (error instanceof RuleError) {
      redirect(backToAdmin(error.message));
    }
    throw error;
  }

  revalidatePath("/admin");
  redirect(backToAdmin());
}

export async function adminCancelEventAction(formData: FormData) {
  const user = await requireAdmin();
  const eventId = String(formData.get("eventId") ?? "");

  try {
    await cancelEventAsAdmin(user, eventId);
  } catch (error) {
    if (error instanceof RuleError) {
      redirect(backToAdmin(error.message));
    }
    throw error;
  }

  revalidatePath("/admin");
  revalidatePath("/");
  revalidatePath("/organiser");
  revalidatePath(`/organiser/events/${eventId}`);
  redirect(backToAdmin());
}
