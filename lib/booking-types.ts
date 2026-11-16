// Shared by the booking action and its client form. A "use server" module may
// only export async functions, so the state shape lives here.
export type BookingState = {
  error?: string;
  fieldErrors?: Record<string, string>;
  fields?: {
    ticketTypeId?: string;
    quantity?: string;
    discountCode?: string;
  };
};
