// Shared by the check-in rule, its server action and the client form. Kept out
// of lib/checkin.ts so the client bundle never pulls in Prisma.
export type ScanOutcome =
  | "accepted"
  | "already_used"
  | "cancelled"
  | "unknown"
  | "wrong_event"
  | "outside_window";

export type ScanResult = {
  result: ScanOutcome;
  message: string;
  ticket?: {
    code: string;
    attendeeName: string;
    typeName: string;
  };
};

export type CheckInState = {
  error?: string;
  result?: ScanResult;
};
