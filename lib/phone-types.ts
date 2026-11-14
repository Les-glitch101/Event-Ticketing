// Shared by the verification actions and their client forms. Kept out of the
// "use server" module because such a file may only export async functions.
export type PhoneState = {
  error?: string;
  fieldError?: string;
  message?: string;
};
