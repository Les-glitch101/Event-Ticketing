"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAdmin } from "@/lib/access";
import { RuleError } from "@/lib/events";
import { reviewStudentVerification } from "@/lib/student-verification";

// Plain form posts so the review queue works without JavaScript. A refusal is
// returned as a query string the page renders.
export async function reviewStudentVerificationAction(formData: FormData) {
  const user = await requireAdmin();
  const attendeeId = String(formData.get("attendeeId") ?? "");
  const decision = formData.get("decision");
  const reason = String(formData.get("reason") ?? "");

  if (decision !== "approved" && decision !== "rejected") {
    redirect("/admin/students?problem=Choose%20approve%20or%20reject.");
  }

  try {
    await reviewStudentVerification(user, attendeeId, decision, reason);
  } catch (error) {
    if (error instanceof RuleError) {
      redirect(
        `/admin/students?problem=${encodeURIComponent(error.message)}`,
      );
    }
    throw error;
  }

  revalidatePath("/admin/students");
  revalidatePath("/admin");
  redirect(`/admin/students?reviewed=${decision}`);
}
