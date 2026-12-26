export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { validateEnvironment } = await import("@/lib/env");
    validateEnvironment();

    const { initObservability } = await import("@/lib/observability");
    initObservability();
  }
}
