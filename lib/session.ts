import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

import { prisma } from "@/lib/prisma";

const COOKIE_NAME = "et_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 7;
const DEVELOPMENT_SECRET =
  "development-only-session-secret-do-not-deploy-this-value";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: string;
};

function secret() {
  const value = process.env.SESSION_SECRET;
  const isDevelopmentPlaceholder =
    value === DEVELOPMENT_SECRET || value?.startsWith("development-only");
  const usableInProduction =
    process.env.NODE_ENV !== "production" || !isDevelopmentPlaceholder;

  if (value && value.length >= 32 && usableInProduction) {
    return value;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "SESSION_SECRET must be a real value of at least 32 characters before this runs in production.",
    );
  }
  // Development fallback only. The committed .env carries a placeholder value
  // and the README says to replace it before deploying anywhere real.
  return DEVELOPMENT_SECRET;
}

function sign(body: string) {
  return createHmac("sha256", secret()).update(body).digest("base64url");
}

type Payload = {
  sub: string;
  exp: number;
  // Matches User.sessionEpoch. A password reset bumps the account's value, so
  // every cookie signed before it stops matching even though it is still valid
  // and signed. Tokens minted before this field existed read as zero, which is
  // also the default on existing accounts, so they keep working until a reset.
  v: number;
};

export function createToken(userId: string, sessionEpoch = 0) {
  const payload: Payload = {
    sub: userId,
    exp: Date.now() + MAX_AGE_SECONDS * 1000,
    v: sessionEpoch,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function verifyToken(token: string): Payload | null {
  const [body, signature] = token.split(".");
  if (!body || !signature) {
    return null;
  }

  const expected = sign(body);
  const given = Buffer.from(signature);
  const wanted = Buffer.from(expected);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(body, "base64url").toString("utf8"),
    ) as Payload;
    if (typeof payload.sub !== "string" || typeof payload.exp !== "number") {
      return null;
    }
    if (payload.exp < Date.now()) {
      return null;
    }
    return {
      ...payload,
      v: typeof payload.v === "number" ? payload.v : 0,
    };
  } catch {
    return null;
  }
}

export async function setSessionCookie(userId: string, sessionEpoch = 0) {
  const store = await cookies();
  store.set(COOKIE_NAME, createToken(userId, sessionEpoch), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie() {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

// US-22: an account that an admin deactivated is treated as signed out, even
// with a cookie that has not expired yet. The token stays valid; the account it
// points at is what stops being accepted. The password version is checked in the
// same read, so a reset signs the account out everywhere without a session table.
// It is optional only so the deactivation rule can be exercised on its own.
export async function findActiveUser(
  userId: string,
  sessionEpoch?: number,
): Promise<SessionUser | null> {
  const account = await prisma.user.findFirst({
    where: { id: userId, isActive: true },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      sessionEpoch: true,
    },
  });
  if (!account) {
    return null;
  }
  if (sessionEpoch !== undefined && account.sessionEpoch !== sessionEpoch) {
    return null;
  }
  return {
    id: account.id,
    name: account.name,
    email: account.email,
    role: account.role,
  };
}

// The account is re-read from the database on every request, so deleting a user
// ends their session immediately rather than when the cookie expires, and a role
// change takes effect on the next request rather than the next sign-in.
export async function getCurrentUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) {
    return null;
  }

  const payload = verifyToken(token);
  if (!payload) {
    return null;
  }

  return findActiveUser(payload.sub, payload.v);
}
