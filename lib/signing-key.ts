// The committed .env carries a development signing key so the door works on a
// fresh clone. That key is in the repository, so it is effectively public: a
// bundle signed with it proves nothing about who made it. Production needs its
// own key, but a missing one should never be silent, so this warns once when the
// door signs with the development key in a production build.
const DEVELOPMENT_KEY_ID = "development";

export type SigningKeyWarning = {
  kid: string;
  message: string;
};

export const DEVELOPMENT_KEY_WARNING =
  "The offline door is signing bundles with the development key from .env. " +
  "That key is committed, so anyone can forge a door bundle. Set " +
  "CHECKIN_SIGNING_KEY to a private key of your own before letting the door run " +
  "in production.";

function readJwk(raw: string): JsonWebKey | null {
  try {
    // Base64 keeps the JSON out of the .env quoting rules.
    return JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as JsonWebKey;
  } catch {
    return null;
  }
}

export function signingJwk(): JsonWebKey {
  const raw = process.env.CHECKIN_SIGNING_KEY;
  if (!raw) {
    throw new Error(
      "CHECKIN_SIGNING_KEY is not set, so the offline door bundle cannot be signed.",
    );
  }
  const jwk = readJwk(raw);
  if (!jwk) {
    throw new Error(
      "CHECKIN_SIGNING_KEY is not valid base64 JSON, so the offline door bundle cannot be signed.",
    );
  }
  return jwk;
}

// A no-op anywhere but a production build: a warning on every `npm run dev`
// would train people to ignore it. The caller decides how to surface it.
export function developmentSigningKeyWarning(
  env: NodeJS.ProcessEnv = process.env,
): SigningKeyWarning | null {
  if (env.NODE_ENV !== "production") return null;
  const raw = env.CHECKIN_SIGNING_KEY;
  if (!raw) return null;

  const jwk = readJwk(raw) as (JsonWebKey & { kid?: string }) | null;
  if (jwk?.kid !== DEVELOPMENT_KEY_ID) return null;

  return { kid: DEVELOPMENT_KEY_ID, message: DEVELOPMENT_KEY_WARNING };
}

let warned = false;

// Logged once per server process. The startup hook calls this, and so does the
// signer, so a build that never loads instrumentation still says it out loud.
export function warnDevelopmentSigningKey(
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (warned) return;
  const warning = developmentSigningKeyWarning(env);
  if (!warning) return;
  warned = true;
  console.warn(`[door] ${warning.message}`);
}
