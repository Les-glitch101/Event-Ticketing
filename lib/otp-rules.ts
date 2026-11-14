// Shared by the server helpers and the client countdown, so the browser never
// imports node:crypto just to know how long a cooldown is.
export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = 10;
export const OTP_MAX_ATTEMPTS = 5;
export const OTP_RESEND_SECONDS = 60;
