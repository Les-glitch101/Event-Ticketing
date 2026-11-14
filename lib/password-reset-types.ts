// Shared by the password reset actions and their client forms. Kept out of the
// "use server" module because such a file may only export async functions.
export type ResetState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  fields?: {
    email?: string;
  };
};
