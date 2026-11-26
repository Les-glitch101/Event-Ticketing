// Shapes shared by the server actions and the client forms. A "use server"
// module may only export async functions, so the state types live here.

export type EventState = {
  error?: string;
  saved?: boolean;
  fieldErrors?: Record<string, string>;
  fields?: {
    title?: string;
    venue?: string;
    location?: string;
    description?: string;
    startsAt?: string;
    endsAt?: string;
    capacity?: string;
  };
};

export type TicketTypeState = {
  error?: string;
  saved?: boolean;
  fieldErrors?: Record<string, string>;
  fields?: {
    name?: string;
    price?: string;
    quantity?: string;
    requiresStudentVerification?: boolean;
  };
};
