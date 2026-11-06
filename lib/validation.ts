import { z } from "zod";

// Deliberately simple. The server checks the shape of the address; only a real
// delivery test proves an address exists, and this project never emails anyone.
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Enter the name you want on the ticket.")
    .max(80, "Keep the name under 80 characters."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(200, "That email address is too long.")
    .regex(EMAIL, "Enter a valid email address, for example you@example.com."),
  password: z
    .string()
    .min(10, "Use at least 10 characters.")
    .max(72, "Use 72 characters or fewer, because bcrypt ignores the rest.")
    .regex(/[A-Za-z]/, "Include at least one letter.")
    .regex(/[0-9]/, "Include at least one number."),
});

export const signInSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .regex(EMAIL, "Enter a valid email address."),
  password: z.string().min(1, "Enter your password."),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type SignInInput = z.infer<typeof signInSchema>;
