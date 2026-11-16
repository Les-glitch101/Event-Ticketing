// Shared by the discount action and its client form. Kept out of the
// "use server" module because such a file may only export async functions.
export type DiscountState = {
  error?: string;
  saved?: boolean;
  fieldErrors?: Record<string, string>;
  fields?: {
    code?: string;
    kind?: string;
    value?: string;
    maxUses?: string;
    expiresAt?: string;
  };
};
