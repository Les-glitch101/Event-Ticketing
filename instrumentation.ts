// Runs once when the Next server boots. The offline door is the one feature that
// depends on a secret to keep working in a deployment, so it is checked here
// rather than on the first scan at a venue, where nobody is watching the log.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { warnDevelopmentSigningKey } = await import("@/lib/signing-key");
  warnDevelopmentSigningKey();
}
