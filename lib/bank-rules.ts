// The banks a South African organiser or attendee can choose from. A list keeps
// the field a select box and the value a known string, so a typo cannot become a
// bank nobody can pay.
export const SA_BANKS = [
  "FNB",
  "Standard Bank",
  "ABSA",
  "Nedbank",
  "Capitec",
  "African Bank",
  "TymeBank",
  "Discovery Bank",
  "Investec",
  "Bidvest Bank",
  "Other",
] as const;

export type SaBank = (typeof SA_BANKS)[number];

// What a payment records: the bank and the last four digits. The full number is
// never stored, because the simulation never needs it and a database of account
// numbers is a liability with no upside.
export type Payer = {
  bankName: string;
  accountLast4: string;
};

export function lastFour(accountNumber: string) {
  return accountNumber.replace(/\D/g, "").slice(-4);
}

export function maskAccount(bankName: string, accountLast4: string) {
  return `${bankName} •••• ${accountLast4}`;
}
