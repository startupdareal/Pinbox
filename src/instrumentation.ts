// Runs once when the Next.js server starts, before it handles requests.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Fail fast: a missing or invalid env var stops the server with a clear message.
    const { getEnv } = await import("./env");
    getEnv();
  }
}
