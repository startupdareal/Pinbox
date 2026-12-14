// Runs once when the Next.js server starts, before it handles requests.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Fail fast: a missing or invalid env var stops the server with a clear message.
    const { getEnv, missingContactVars } = await import("./env");
    const missing = missingContactVars(getEnv());
    if (missing.length > 0) {
      // PRD 0010 req. 19: say which, so "Assine agora" doesn't vanish unnoticed.
      const { log } = await import("./server/log");
      log.warn("contact variables not set: Assine agora and the support links are limited", {
        missing,
      });
    }
  }
}
