import bcrypt from "bcryptjs";

import { sendEmail } from "@/lib/email";
import {
  generateOtp,
  isOtpExpired,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_SECONDS,
  OTP_TTL_MINUTES,
  secondsUntilResend,
} from "@/lib/otp";

// A change of cell number and a change of banking details are the same job: one
// pending row per user, a hashed six-digit code with an expiry and an attempt
// cap, a readable copy only on the development preview path, and a write that
// happens only once the code comes back. The flow lives here so the cap and the
// claim cannot drift apart between the two.
const CODE_COST = 10;

export type CodeRecord = {
  codeHash: string;
  expiresAt: Date;
  createdAt: Date;
  attempts: number;
  previewCode: string | null;
};

export type IssuedCode = {
  codeHash: string;
  expiresAt: Date;
};

// Each caller keeps its own table, so it supplies the six operations instead of
// the flow knowing about Prisma models. Every row is keyed by the user id.
export type CodeTable<TPayload> = {
  read(userId: string): Promise<(CodeRecord & TPayload) | null>;
  write(
    userId: string,
    payload: TPayload,
    code: IssuedCode,
    previewCode: string | null,
  ): Promise<void>;
  replaceCode(
    userId: string,
    code: IssuedCode,
    previewCode: string | null,
  ): Promise<void>;
  // Increments the attempt count, but only while it is still under the cap, so
  // two parallel guesses cannot overwrite each other's count.
  countFailure(userId: string): Promise<void>;
  remove(userId: string): Promise<number>;
  removeExpired(userId: string, now: Date): Promise<number>;
};

// The four refusals a person can see, worded by the caller because an account
// number and a cell number are not the same thing to retype.
export type CodeMessages = {
  missing: string;
  expired: string;
  tooMany: string;
  wrong: string;
};

export type CodeResult = { ok: true } | { ok: false; error: string };

const RECORD_COLUMNS = {
  codeHash: true,
  expiresAt: true,
  createdAt: true,
  attempts: true,
  previewCode: true,
} as const;

// The shape the factory needs from a Prisma model. Both delegates fit it; the
// parameter is `unknown` because Prisma types each model's arguments far more
// narrowly than the generic ones here.
type CodeModel = {
  findUnique(args: unknown): Promise<unknown>;
  upsert(args: unknown): Promise<unknown>;
  update(args: unknown): Promise<unknown>;
  updateMany(args: unknown): Promise<unknown>;
  deleteMany(args: unknown): Promise<{ count: number }>;
};

// One table per model: the payload columns are all that differ, so the code
// columns and the write shapes are written once.
export function prismaCodeTable<TPayload>(
  model: unknown,
  payload: Record<string, true>,
): CodeTable<TPayload> {
  const delegate = model as CodeModel;
  const select = { ...payload, ...RECORD_COLUMNS };
  const read = (userId: string) =>
    delegate.findUnique({ where: { userId }, select }) as Promise<
      (CodeRecord & TPayload) | null
    >;

  return {
    read,
    write: async (userId, value, code, previewCode) => {
      await delegate.upsert({
        where: { userId },
        create: { userId, ...value, ...code, previewCode },
        update: {
          ...value,
          ...code,
          attempts: 0,
          createdAt: new Date(),
          previewCode,
        },
      });
    },
    replaceCode: async (userId, code, previewCode) => {
      await delegate.update({
        where: { userId },
        data: {
          ...code,
          attempts: 0,
          createdAt: new Date(),
          previewCode,
        },
      });
    },
    countFailure: async (userId) => {
      await delegate.updateMany({
        where: { userId, attempts: { lt: OTP_MAX_ATTEMPTS } },
        data: { attempts: { increment: 1 } },
      });
    },
    remove: async (userId) =>
      (await delegate.deleteMany({ where: { userId } })).count,
    removeExpired: async (userId, now) =>
      (await delegate.deleteMany({ where: { userId, expiresAt: { lte: now } } }))
        .count,
  };
}

async function issue(): Promise<IssuedCode & { code: string }> {
  const code = generateOtp();
  const codeHash = await bcrypt.hash(code, CODE_COST);
  const expiresAt = new Date(Date.now() + OTP_TTL_MINUTES * 60 * 1000);
  return { code, codeHash, expiresAt };
}

// The code is sent before the row is written, so a failed send leaves nothing
// behind and one write records both the new code and the development preview.
export async function requestCode<TPayload>(input: {
  userId: string;
  email: string;
  subject: string;
  text: (code: string, payload: TPayload) => string;
  payload: TPayload;
  table: CodeTable<TPayload>;
}): Promise<{ preview: boolean }> {
  const { code, codeHash, expiresAt } = await issue();
  const result = await sendEmail({
    to: input.email,
    subject: input.subject,
    text: input.text(code, input.payload),
  });

  await input.table.write(
    input.userId,
    input.payload,
    { codeHash, expiresAt },
    result.preview ? code : null,
  );

  return { preview: result.preview };
}

// A code that never arrived can be replaced without retyping the details: the
// pending row keeps them, and only the code and its clock change. The caller
// reads the row first, because it decides what to do when there is none.
export async function resendCode<TPayload>(input: {
  userId: string;
  email: string;
  subject: string;
  text: (code: string, record: CodeRecord & TPayload) => string;
  record: CodeRecord & TPayload;
  table: CodeTable<TPayload>;
}): Promise<{ preview: boolean }> {
  const { code, codeHash, expiresAt } = await issue();
  const result = await sendEmail({
    to: input.email,
    subject: input.subject,
    text: input.text(code, input.record),
  });

  // One write, like the first request, so a throw from the send leaves the code
  // that was already there untouched.
  await input.table.replaceCode(
    input.userId,
    { codeHash, expiresAt },
    result.preview ? code : null,
  );

  return { preview: result.preview };
}

// An expired code can never be entered successfully, so the row is dropped here
// rather than left as a form that can only fail.
export async function pendingCode<TPayload>(input: {
  userId: string;
  table: CodeTable<TPayload>;
}): Promise<{
  pending: (CodeRecord & TPayload) | null;
  expiredDropped: boolean;
}> {
  const record = await input.table.read(input.userId);
  if (!record) {
    return { pending: null, expiredDropped: false };
  }
  if (!isOtpExpired(record.expiresAt)) {
    return { pending: record, expiredDropped: false };
  }

  await input.table.removeExpired(input.userId, new Date());
  return { pending: null, expiredDropped: true };
}

// Whole seconds left on the resend cooldown, never negative.
export function secondsUntilNextCode(createdAt: Date) {
  return secondsUntilResend(createdAt, OTP_RESEND_SECONDS);
}

// Checks the code, then hands the record to the caller's own transaction, which
// claims the row and writes what it guards. The claim is a conditional delete,
// the same shape the other one-time-code flows use, so two correct submissions
// cannot both apply and the loser gets an answer instead of a Prisma P2025.
export async function confirmCode<TPayload>(input: {
  userId: string;
  code: string;
  table: CodeTable<TPayload>;
  messages: CodeMessages;
  apply(userId: string, record: CodeRecord & TPayload): Promise<boolean>;
}): Promise<CodeResult> {
  const record = await input.table.read(input.userId);
  if (!record) {
    return { ok: false, error: input.messages.missing };
  }
  if (isOtpExpired(record.expiresAt)) {
    return { ok: false, error: input.messages.expired };
  }
  if (record.attempts >= OTP_MAX_ATTEMPTS) {
    return { ok: false, error: input.messages.tooMany };
  }

  const matches = await bcrypt.compare(input.code, record.codeHash);
  if (!matches) {
    await input.table.countFailure(input.userId);
    return { ok: false, error: input.messages.wrong };
  }

  const applied = await input.apply(input.userId, record);
  return applied ? { ok: true } : { ok: false, error: input.messages.missing };
}
