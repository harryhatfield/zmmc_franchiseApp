export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { env } = await import("@/lib/env");
    // Fail fast at server start if configuration is missing.
    const config = env();
    if (config.APP_ENV === "staging") {
      const { prepareStaging } = await import("@/db/staging");
      await prepareStaging(config);
    }
  }
}
