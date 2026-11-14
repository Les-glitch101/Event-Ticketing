// Shared by the server actions and the client forms. Kept out of the action
// module because a "use server" file may only export async functions.
export type AuthState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  fields?: {
    name?: string;
    email?: string;
    phone?: string;
  };
};
