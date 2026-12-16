export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { env } = await import("@/lib/env");
    // Fail fast at server start if configuration is missing.
    env();
  }
}
