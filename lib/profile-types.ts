// Shared by the profile actions and their client forms. Kept out of the
// "use server" module because such a file may only export async functions.
export type ProfileState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  fields?: {
    phone?: string;
  };
  message?: string;
};
