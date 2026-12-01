"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireOrganiser } from "@/lib/access";
import { parseSastDateTime } from "@/lib/datetime";
import type { DiscountState } from "@/lib/discount-types";
import {
  createDiscountCode,
  setDiscountActive,
} from "@/lib/discounts";
import { RuleError } from "@/lib/events";
import { discountCodeSchema, fieldErrorsFrom } from "@/lib/validation";

function revalidateDiscounts(eventId: string) {
  revalidatePath("/organiser");
  revalidatePath(`/organiser/events/${eventId}`);
  revalidatePath(`/organiser/events/${eventId}/discounts`);
}

export async function createDiscountCodeAction(
  _previous: DiscountState,
  formData: FormData,
): Promise<DiscountState> {
  const user = await requireOrganiser();
  const eventId = String(formData.get("eventId") ?? "");
  const raw = {
    code: String(formData.get("code") ?? ""),
    kind: String(formData.get("kind") ?? ""),
    value: String(formData.get("value") ?? ""),
    maxUses: String(formData.get("maxUses") ?? ""),
    expiresAt: String(formData.get("expiresAt") ?? ""),
  };

  const parsed = discountCodeSchema.safeParse(raw);
  if (!parsed.success) {
    return { fieldErrors: fieldErrorsFrom(parsed.error.issues), fields: raw };
  }

  // Percent arrives as a whole number; rand arrives as rand and becomes cents,
  // so the database only ever stores one unit for each kind.
  const value =
    parsed.data.kind === "percent"
      ? Number(parsed.data.value)
      : Math.round(Number(parsed.data.value.replace(",", ".")) * 100);

  const expiresAt = parsed.data.expiresAt
    ? parseSastDateTime(parsed.data.expiresAt)
    : null;

  try {
    await createDiscountCode(user, eventId, {
      code: parsed.data.code,
      kind: parsed.data.kind,
      value,
      maxUses: parsed.data.maxUses ? Number(parsed.data.maxUses) : null,
      expiresAt,
    });
  } catch (error) {
    if (error instanceof RuleError) {
      return { error: error.message, fields: raw };
    }
    throw error;
  }

  revalidateDiscounts(eventId);
  return { saved: true };
}

export async function setDiscountActiveAction(formData: FormData) {
  const user = await requireOrganiser();
  const eventId = String(formData.get("eventId") ?? "");
  const codeId = String(formData.get("codeId") ?? "");
  const isActive = String(formData.get("active") ?? "") === "1";

  try {
    await setDiscountActive(user, eventId, codeId, isActive);
  } catch (error) {
    if (error instanceof RuleError) {
      redirect(
        `/organiser/events/${eventId}/discounts?problem=${encodeURIComponent(error.message)}`,
      );
    }
    throw error;
  }

  revalidateDiscounts(eventId);
  redirect(`/organiser/events/${eventId}/discounts`);
}
