// Shared by the profile actions and their client forms. Kept out of the
// "use server" module because such a file may only export async functions.
// The phone confirmation redirects with a flag instead of returning state, so
// this carries only what the two phone forms can show in place.
export type ProfileState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  fields?: {
    phone?: string;
    bankName?: string;
    accountHolder?: string;
    accountNumber?: string;
    branchCode?: string;
  };
  message?: string;
};

export type StudentVerificationState = {
  error?: string;
  saved?: boolean;
  message?: string;
  fieldErrors?: Record<string, string>;
  fields?: {
    studentEmail?: string;
  };
};
